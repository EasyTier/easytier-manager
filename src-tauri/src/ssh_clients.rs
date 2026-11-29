use std::net::{IpAddr, SocketAddr};
#[cfg(any(windows, target_os = "macos"))]
use std::path::Path;

/// 系统接受协议请求后即结束，避免在客户端认证期间重复打开会话。
#[cfg(any(windows, target_os = "macos", test))]
fn launch_nyaterm(
    host: IpAddr,
    mut open_protocol: impl FnMut(&str) -> Result<(), String>,
    open_path: impl FnOnce(&str) -> Result<(), String>,
) -> Result<(), String> {
    for scheme in ["nyaterm", "nyaterm-preview"] {
        if open_protocol(&format!("{scheme}://connect/ssh?host={host}&port=22")).is_ok() {
            return Ok(());
        }
    }
    open_path(&format!("ssh://{}", SocketAddr::new(host, 22)))
        .map_err(|e| format!("协议不可用，请检查设置中的 NyaTerm 备用路径。{e}"))
}

/// 通过 Windows Shell 启动协议或指定程序；参数只包含由 IP 地址构造的 SSH 链接和固定选项。
#[cfg(windows)]
fn shell_open(file: &str, args: &str) -> Result<(), String> {
    use windows_sys::Win32::UI::Shell::{
        ShellExecuteExW, SEE_MASK_FLAG_NO_UI, SEE_MASK_NOASYNC, SHELLEXECUTEINFOW,
    };
    if file.contains('\0') {
        return Err("路径包含无效字符".into());
    }
    let file: Vec<u16> = file.encode_utf16().chain([0]).collect();
    let args: Vec<u16> = args.encode_utf16().chain([0]).collect();
    let mut info = SHELLEXECUTEINFOW {
        cbSize: std::mem::size_of::<SHELLEXECUTEINFOW>() as u32,
        fMask: SEE_MASK_FLAG_NO_UI | SEE_MASK_NOASYNC,
        lpFile: file.as_ptr(),
        lpParameters: args.as_ptr(),
        nShow: windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL,
        ..Default::default()
    };
    // 两个以 NUL 结尾的缓冲区在同步调用返回前保持有效。
    if unsafe { ShellExecuteExW(&mut info) } == 0 {
        return Err(std::io::Error::last_os_error().to_string());
    }
    Ok(())
}

/// 先确认协议有关联程序，避免没有安装版时由 Windows 弹出应用选择器。
#[cfg(windows)]
fn open_protocol(url: &str) -> Result<(), String> {
    use windows_sys::Win32::UI::Shell::{
        AssocQueryStringW, ASSOCF_IS_PROTOCOL, ASSOCSTR_EXECUTABLE,
    };
    let (scheme, _) = url.split_once(':').ok_or("无效协议")?;
    let scheme: Vec<u16> = scheme.encode_utf16().chain([0]).collect();
    let mut length = 0;
    // 使用空输出缓冲区查询所需长度，不读取或修改注册表中的启动命令。
    let status = unsafe {
        AssocQueryStringW(
            ASSOCF_IS_PROTOCOL,
            ASSOCSTR_EXECUTABLE,
            scheme.as_ptr(),
            std::ptr::null(),
            std::ptr::null_mut(),
            &mut length,
        )
    };
    if status < 0 || length == 0 {
        return Err("未注册协议处理程序".into());
    }
    shell_open(url, "")
}

/// 用户提供路径时只接受实际存在的绝对 EXE 路径，不把设置内容解释为命令。
#[cfg(windows)]
fn open_exe(path: &str, args: &str) -> Result<(), String> {
    let exe = Path::new(path);
    if !exe.is_absolute()
        || !exe
            .extension()
            .is_some_and(|e| e.eq_ignore_ascii_case("exe"))
        || !exe.is_file()
    {
        return Err("请填写已存在的 .exe 文件的完整路径".into());
    }
    shell_open(path, args)
}

/// 使用 Launch Services 打开链接，检查 open 的退出状态而不是仅检查进程是否启动。
#[cfg(target_os = "macos")]
fn mac_open(args: &[&str]) -> Result<(), String> {
    let output = std::process::Command::new("/usr/bin/open")
        .args(args)
        .output()
        .map_err(|e| e.to_string())?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
    }
    Ok(())
}

/// 优先使用 NyaTerm 注册的专属协议，再按本机配置定位便携版或应用包。
#[tauri::command]
pub(crate) fn open_nyaterm(host: IpAddr, path: String) -> Result<(), String> {
    #[cfg(windows)]
    return launch_nyaterm(host, open_protocol, |url| {
        if !path.trim().is_empty() {
            return open_exe(path.trim(), url);
        }
        for (base, relative) in [
            ("ProgramFiles", "NyaTerm/NyaTerm.exe"),
            ("LOCALAPPDATA", "Programs/NyaTerm/NyaTerm.exe"),
        ] {
            if let Some(base) = std::env::var_os(base) {
                let exe = Path::new(&base).join(relative);
                if exe.is_file() {
                    return open_exe(&exe.to_string_lossy(), url);
                }
            }
        }
        shell_open("NyaTerm.exe", url)
    });
    #[cfg(target_os = "macos")]
    return launch_nyaterm(
        host,
        |url| mac_open(&[url]),
        |url| {
            let app = path.trim();
            if app.is_empty() {
                // 按应用名解析，兼容 /Applications 和用户自己的 Applications 目录。
                return mac_open(&["-a", "NyaTerm", url]);
            }
            let bundle = Path::new(app);
            if !bundle.is_absolute()
                || !bundle.is_dir()
                || !bundle
                    .extension()
                    .is_some_and(|e| e.eq_ignore_ascii_case("app"))
            {
                return Err("请填写已存在的 .app 应用包的完整路径".into());
            }
            mac_open(&["-a", app, url])
        },
    );
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        let _ = (host, path);
        Err("NyaTerm 快捷连接仅支持 Windows 和 macOS".into())
    }
}

/// 直接调用 Xshell 的 -url 选项，不依赖系统默认 SSH 客户端。
#[tauri::command]
pub(crate) fn open_xshell(host: IpAddr, path: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        let args = format!("-url ssh://{}", SocketAddr::new(host, 22));
        let path = path.trim();
        if !path.is_empty() {
            return open_exe(path, &args);
        }
        shell_open("Xshell.exe", &args).map_err(|e| format!("请在设置中指定 Xshell 路径。{e}"))
    }
    #[cfg(not(windows))]
    {
        let _ = (host, path);
        Err("Xshell 仅支持 Windows".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 未注册的协议和无效的 Xshell 路径应直接报错，不弹窗或启动 SSH 会话。
    #[cfg(windows)]
    #[test]
    fn rejects_unregistered_protocol_and_invalid_exe() {
        assert!(open_protocol("etm-test-no-ssh-handler://connect").is_err());
        assert!(open_xshell("127.0.0.1".parse().unwrap(), "relative.exe".into()).is_err());
    }

    /// 模拟不同安装状态，确认每次只交付一个连接，回退失败不会被吞掉。
    #[test]
    fn nyaterm_launch_order() {
        for success in 0..4 {
            let mut protocols = Vec::new();
            let mut fallback = None;
            let result = launch_nyaterm(
                "::1".parse().unwrap(),
                |url| {
                    protocols.push(url.to_owned());
                    if protocols.len() == success + 1 {
                        Ok(())
                    } else {
                        Err("未注册".into())
                    }
                },
                |url| {
                    fallback = Some(url.to_owned());
                    if success == 2 {
                        Ok(())
                    } else {
                        Err("路径不存在".into())
                    }
                },
            );
            let expected = [
                "nyaterm://connect/ssh?host=::1&port=22",
                "nyaterm-preview://connect/ssh?host=::1&port=22",
            ];
            assert_eq!(protocols, expected[..(success + 1).min(2)]);
            assert_eq!(
                fallback.as_deref(),
                (success >= 2).then_some("ssh://[::1]:22")
            );
            assert_eq!(result.is_ok(), success < 3);
        }
    }
}
