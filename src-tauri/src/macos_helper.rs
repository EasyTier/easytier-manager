//! macOS 一次性提权 helper。
//!
//! 首次启动时通过系统授权拉起一个常驻 root 进程，随后应用通过本地 Unix socket
//! 请求启动/停止内核，避免每次连接都弹授权框。AppleScript 的
//! `with administrator privileges` 没有可长期复用的凭据缓存，所以必须有一个
//! 长期存活的 root 进程来复用那一次授权。
//!
//! 关键点：helper 必须通过 `fork` + `setsid` 脱离授权上下文。`nohup ... &` 只忽略
//! SIGHUP，macOS 在 Authorization Services 上下文退出时会回收同一 session 的
//! 后台进程，导致 helper 立刻死亡、每次操作都重新弹密码框。
//!
//! 安全约束：
//! - socket 位于 root 可写的 /private/var/run，创建后 chown 给当前用户并设为 0600，
//!   只有该用户能连接。
//! - 启动请求中的内核路径必须与受管目录一致，helper 不执行任意命令。

use serde::{Deserialize, Serialize};
use std::ffi::CString;
use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::os::unix::fs::PermissionsExt;
use std::os::unix::io::IntoRawFd;
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};

const IO_TIMEOUT: Duration = Duration::from_secs(5);
const HELPER_READY_TIMEOUT: Duration = Duration::from_secs(10);
const START_STABILITY_WINDOW: Duration = Duration::from_millis(150);
const STOP_WAIT_TIMEOUT: Duration = Duration::from_millis(1200);

/// 保证一批并发的启动/停止请求最多只弹一次系统授权框。
static HELPER_LOCK: Mutex<()> = Mutex::new(());

#[derive(Debug, Default, Deserialize, Serialize)]
struct Request {
    cmd: String,
    #[serde(default)]
    argv: Vec<String>,
    #[serde(default)]
    pid: u32,
    #[serde(default)]
    force: bool,
}

#[derive(Debug, Deserialize, Serialize)]
struct Response {
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pid: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

impl Response {
    fn success(pid: Option<u32>) -> Self {
        Self {
            ok: true,
            pid,
            error: None,
        }
    }

    fn failure(message: impl Into<String>) -> Self {
        Self {
            ok: false,
            pid: None,
            error: Some(message.into()),
        }
    }
}

/// socket 带协议版本，避免升级后复用旧版本残留的 helper。
fn socket_path(uid: u32) -> String {
    format!("/private/var/run/easytier-manager-pro-v2-{uid}.sock")
}

fn helper_log_path(data_dir: &Path) -> PathBuf {
    data_dir.join("logs/macos-helper.log")
}

fn log_tail(data_dir: &Path, max_lines: usize) -> String {
    match fs::read_to_string(helper_log_path(data_dir)) {
        Ok(text) => text
            .lines()
            .rev()
            .take(max_lines)
            .collect::<Vec<_>>()
            .into_iter()
            .rev()
            .collect::<Vec<_>>()
            .join("\n"),
        Err(_) => String::new(),
    }
}

fn failure_message(response: Response) -> String {
    response
        .error
        .unwrap_or_else(|| "macOS helper returned an empty error".to_string())
}

fn call(socket: &str, request: &Request) -> Result<Response, String> {
    let mut stream = UnixStream::connect(socket)
        .map_err(|error| format!("failed to connect macOS helper: {error}"))?;
    let _ = stream.set_read_timeout(Some(IO_TIMEOUT));
    let _ = stream.set_write_timeout(Some(IO_TIMEOUT));

    let payload = serde_json::to_string(request)
        .map_err(|error| format!("failed to encode helper request: {error}"))?;
    stream
        .write_all(payload.as_bytes())
        .and_then(|_| stream.write_all(b"\n"))
        .and_then(|_| stream.flush())
        .map_err(|error| format!("failed to send helper request: {error}"))?;

    let mut line = String::new();
    BufReader::new(&stream)
        .read_line(&mut line)
        .map_err(|error| format!("failed to read helper response: {error}"))?;
    let response: Response = serde_json::from_str(&line)
        .map_err(|error| format!("invalid helper response: {error}"))?;
    if !response.ok {
        return Err(failure_message(response));
    }
    Ok(response)
}

fn is_alive(socket: &str) -> bool {
    let request = Request {
        cmd: "ping".to_string(),
        ..Default::default()
    };
    call(socket, &request).is_ok()
}

/// 确保 root helper 已运行；首次调用会弹一次系统授权框。
///
/// 整个「探活 → 提权拉起 → 等待就绪」过程加锁，避免并发请求重复弹框，
/// 也避免两个 helper 同时抢同一个 socket。
fn ensure_helper(data_dir: &Path) -> Result<String, String> {
    let _guard = HELPER_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let uid = unsafe { libc::getuid() };
    let socket = socket_path(uid);
    if is_alive(&socket) {
        return Ok(socket);
    }

    let exe = std::env::current_exe()
        .map_err(|error| format!("failed to locate application executable: {error}"))?;
    let data_dir = data_dir
        .canonicalize()
        .unwrap_or_else(|_| data_dir.to_path_buf());
    // 同步调用 spawn 模式：父进程 fork 后立即退出，子进程 setsid 后成为独立 session，
    // 不会再被授权上下文回收。不再使用 nohup/& 后台化。
    let lines = [
        "on run argv",
        "set helperPath to quoted form of item 1 of argv",
        "set socketPath to quoted form of item 2 of argv",
        "set uidText to item 3 of argv",
        "set dataDirPath to quoted form of item 4 of argv",
        "set commandLine to helperPath & \" --macos-helper-spawn \" & socketPath & \" \" & uidText & \" \" & dataDirPath",
        "do shell script commandLine with administrator privileges",
        "end run",
    ];
    crate::run_osascript(
        &lines,
        &[
            exe.to_string_lossy().to_string(),
            socket.clone(),
            uid.to_string(),
            data_dir.to_string_lossy().to_string(),
        ],
    )
    .map_err(|error| format!("failed to authorize macOS helper: {error}"))?;

    let deadline = Instant::now() + HELPER_READY_TIMEOUT;
    while Instant::now() < deadline {
        if is_alive(&socket) {
            return Ok(socket);
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    let tail = log_tail(&data_dir, 20);
    if tail.is_empty() {
        Err("macOS helper did not become ready after authorization".to_string())
    } else {
        Err(format!("macOS helper did not become ready after authorization:\n{tail}"))
    }
}

/// 受管内核路径，每次请求都重新解析，兼容内核升级替换 resource/current。
fn managed_core(data_dir: &Path) -> Result<PathBuf, String> {
    let core = data_dir.join("resource/current/easytier-core");
    core.canonicalize()
        .map_err(|error| format!("managed core is missing: {error}"))
}

/// 通过 helper 以 root 启动内核，返回内核 PID。
pub fn start_core(args: &[String], data_dir: &Path) -> Result<u32, String> {
    let socket = ensure_helper(data_dir)?;
    let request = Request {
        cmd: "start".to_string(),
        argv: args.to_vec(),
        ..Default::default()
    };
    let response = call(&socket, &request)?;
    response
        .pid
        .ok_or_else(|| "macOS helper did not return a core PID".to_string())
}

/// 通过 helper 以 root 停止内核。
pub fn stop_core(pid: u32, force: bool, data_dir: &Path) -> Result<(), String> {
    if pid <= 1 {
        return Err("invalid process id".to_string());
    }
    let socket = ensure_helper(data_dir)?;
    let request = Request {
        cmd: "stop".to_string(),
        pid,
        force,
        ..Default::default()
    };
    call(&socket, &request)?;
    Ok(())
}

/// main 在授权上下文中调用：fork 出独立 session 的 helper 后立即返回。
/// 必须在 Tauri 初始化之前、进程仍为单线程时调用。
pub fn spawn_macos_helper(socket: &str, uid: u32, data_dir: &str) {
    if socket.is_empty() || data_dir.is_empty() {
        eprintln!("invalid macOS helper spawn arguments");
        return;
    }

    let exe = match std::env::current_exe() {
        Ok(exe) => exe,
        Err(error) => {
            eprintln!("failed to locate application executable: {error}");
            return;
        }
    };
    let args = [
        exe.to_string_lossy().into_owned(),
        "--macos-helper".to_string(),
        socket.to_string(),
        uid.to_string(),
        data_dir.to_string(),
    ];
    let c_args = match args
        .iter()
        .map(|arg| CString::new(arg.as_str()))
        .collect::<Result<Vec<_>, _>>()
    {
        Ok(args) => args,
        Err(error) => {
            eprintln!("invalid macOS helper argument: {error}");
            return;
        }
    };
    let mut c_ptrs: Vec<*const libc::c_char> = c_args.iter().map(|arg| arg.as_ptr()).collect();
    c_ptrs.push(std::ptr::null());

    let log_path = helper_log_path(Path::new(data_dir));
    if let Some(parent) = log_path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let log_file = match fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&log_path)
    {
        Ok(file) => file,
        Err(error) => {
            eprintln!("failed to open macOS helper log: {error}");
            return;
        }
    };
    let _ = fs::set_permissions(&log_path, fs::Permissions::from_mode(0o644));
    if let Ok(c_path) = CString::new(log_path.to_string_lossy().as_bytes()) {
        unsafe {
            libc::chown(c_path.as_ptr(), uid, 0);
        }
    }
    let log_fd = log_file.into_raw_fd();

    let pid = unsafe { libc::fork() };
    if pid < 0 {
        eprintln!("failed to fork macOS helper");
        unsafe {
            libc::close(log_fd);
        }
        return;
    }
    if pid > 0 {
        // 父进程立即退出，让 do shell script 返回，不等待 helper 生命周期。
        unsafe {
            libc::close(log_fd);
        }
        return;
    }

    unsafe {
        if libc::setsid() < 0 {
            eprintln!("setsid failed, helper may be reaped with the authorization context");
        }
        let devnull = libc::open(b"/dev/null\0".as_ptr() as *const libc::c_char, libc::O_RDONLY);
        if devnull >= 0 {
            libc::dup2(devnull, 0);
            libc::close(devnull);
        }
        libc::dup2(log_fd, 1);
        libc::dup2(log_fd, 2);
        if log_fd > 2 {
            libc::close(log_fd);
        }
        libc::execv(c_args[0].as_ptr(), c_ptrs.as_ptr());
        eprintln!("failed to exec macOS helper");
        libc::_exit(127);
    }
}

/// 由 main 在检测到 `--macos-helper` 时调用，进入常驻 root 服务模式。
pub fn run_macos_helper(socket: &str, uid: u32, data_dir: &str) {
    if socket.is_empty() || data_dir.is_empty() {
        eprintln!("invalid macOS helper arguments");
        return;
    }
    if let Err(error) = serve(socket, uid, data_dir) {
        eprintln!("macOS helper exited: {error}");
    }
}

fn serve(socket: &str, uid: u32, data_dir: &str) -> Result<(), String> {
    let data_dir = Path::new(data_dir)
        .canonicalize()
        .map_err(|error| format!("invalid managed data directory: {error}"))?;
    // 已有存活 helper 时直接退出，绝不删除别人的 socket。
    if UnixStream::connect(socket).is_ok() {
        return Ok(());
    }

    let path = Path::new(socket);
    if path.exists() {
        fs::remove_file(path)
            .map_err(|error| format!("failed to remove stale helper socket: {error}"))?;
    }
    // 在 bind 前收紧 umask，消除创建后到 chmod 0600 之间的默认权限暴露窗口。
    let previous_umask = unsafe { libc::umask(0o077) };
    let bind_result = UnixListener::bind(path);
    unsafe {
        libc::umask(previous_umask);
    }
    let listener =
        bind_result.map_err(|error| format!("failed to bind helper socket: {error}"))?;
    fs::set_permissions(path, fs::Permissions::from_mode(0o600))
        .map_err(|error| format!("failed to set helper socket permissions: {error}"))?;
    let c_path = CString::new(socket.as_bytes())
        .map_err(|error| format!("invalid helper socket path: {error}"))?;
    // 非 root 运行时（开发/测试）socket 已属于当前用户，无需也不能 chown。
    let owner_matches = unsafe {
        let mut info: libc::stat = std::mem::zeroed();
        libc::stat(c_path.as_ptr(), &mut info) == 0 && info.st_uid == uid
    };
    if !owner_matches && unsafe { libc::chown(c_path.as_ptr(), uid, 0) } != 0 {
        return Err("failed to assign helper socket to the console user".to_string());
    }

    for stream in listener.incoming() {
        match stream {
            Ok(stream) => {
                let data_dir = data_dir.clone();
                std::thread::spawn(move || handle(stream, &data_dir));
            }
            Err(error) => eprintln!("macOS helper connection failed: {error}"),
        }
    }
    Ok(())
}

fn handle(mut stream: UnixStream, data_dir: &Path) {
    let _ = stream.set_read_timeout(Some(IO_TIMEOUT));
    let _ = stream.set_write_timeout(Some(IO_TIMEOUT));

    let mut line = String::new();
    if BufReader::new(&stream).read_line(&mut line).is_err() {
        return;
    }
    let request: Request = match serde_json::from_str(&line) {
        Ok(request) => request,
        Err(error) => {
            let response = Response::failure(format!("invalid request: {error}"));
            let _ = serde_json::to_writer(&mut stream, &response);
            let _ = stream.write_all(b"\n");
            let _ = stream.flush();
            return;
        }
    };

    let response = match request.cmd.as_str() {
        "ping" => Response::success(None),
        "start" => start_core_as_root(&request.argv, data_dir),
        "stop" => stop_core_as_root(request.pid, request.force, data_dir),
        _ => Response::failure("unknown helper command"),
    };
    if let Err(error) = serde_json::to_writer(&mut stream, &response) {
        eprintln!("macOS helper failed to write response: {error}");
        return;
    }
    let _ = stream.write_all(b"\n");
    let _ = stream.flush();
}

/// 判断进程是否已退出（kill(pid, 0) 返回 ESRCH）。
fn is_process_missing(pid: u32) -> bool {
    if unsafe { libc::kill(pid as i32, 0) } == 0 {
        return false;
    }
    std::io::Error::last_os_error().raw_os_error() == Some(libc::ESRCH)
}

/// 检查受管内核是否已针对同一配置文件运行，避免 macOS 下重复拉起冲突实例。
fn is_managed_config_running(core: &Path, config_path: &str) -> bool {
    let Ok(output) = Command::new("/bin/ps")
        .args(["-awwxo", "args="])
        .output()
    else {
        return false;
    };
    if !output.status.success() {
        return false;
    }
    let core_text = core.to_string_lossy();
    let managed_arg = format!(" {core_text}");
    let config_marker = format!("--config-file {config_path}");
    String::from_utf8_lossy(&output.stdout).lines().any(|line| {
        let trimmed = line.trim();
        let is_core =
            trimmed.starts_with(core_text.as_ref()) || trimmed.contains(&managed_arg);
        if !is_core {
            return false;
        }
        match trimmed.find(&config_marker) {
            Some(pos) => {
                let rest = &trimmed[pos + config_marker.len()..];
                rest.is_empty() || rest.starts_with(char::is_whitespace)
            }
            None => false,
        }
    })
}

fn start_core_as_root(argv: &[String], data_dir: &Path) -> Response {
    if argv.len() < 4 {
        return Response::failure("invalid start arguments");
    }
    let expected_core = match managed_core(data_dir) {
        Ok(core) => core,
        Err(error) => return Response::failure(error),
    };
    let core = match Path::new(&argv[0]).canonicalize() {
        Ok(core) => core,
        Err(error) => return Response::failure(format!("invalid core path: {error}")),
    };
    if core != expected_core {
        return Response::failure("core path is outside the managed directory");
    }
    if is_managed_config_running(&core, &argv[3]) {
        return Response::failure("configuration is already running");
    }

    // argv 由 start_core_macos 构造：
    // [core, logDir, logLevel, config, rpcPortal, logSize, logCount, ...processArgs]
    let mut args = vec![
        "--file-log-dir".to_string(),
        argv[1].clone(),
        "--file-log-level".to_string(),
        argv[2].clone(),
        "--config-file".to_string(),
        argv[3].clone(),
    ];
    if let Some(size) = argv.get(5) {
        if !size.is_empty() {
            args.push("--file-log-size".to_string());
            args.push(size.clone());
        }
    }
    if let Some(count) = argv.get(6) {
        if !count.is_empty() {
            args.push("--file-log-count".to_string());
            args.push(count.clone());
        }
    }
    if let Some(portal) = argv.get(4) {
        if !portal.is_empty() {
            args.push("--rpc-portal".to_string());
            args.push(portal.clone());
        }
    }
    for extra in argv.iter().skip(7) {
        args.push(extra.clone());
    }

    match Command::new(&core)
        .args(&args)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
    {
        Ok(mut child) => {
            let pid = child.id();
            // 短暂观察是否秒退（例如端口占用、参数或 TUN 初始化失败），避免立刻误报启动成功。
            let deadline = Instant::now() + START_STABILITY_WINDOW;
            while Instant::now() < deadline {
                match child.try_wait() {
                    Ok(Some(status)) => {
                        let code = status
                            .code()
                            .map(|value| value.to_string())
                            .unwrap_or_else(|| "signal".to_string());
                        return Response::failure(format!(
                            "easytier-core exited immediately after launch (code: {code})"
                        ));
                    }
                    Ok(None) => std::thread::sleep(Duration::from_millis(30)),
                    Err(_) => break,
                }
            }
            // helper 长期存活，必须回收内核退出后的 zombie。
            std::thread::spawn(move || {
                let _ = child.wait();
            });
            Response::success(Some(pid))
        }
        Err(error) => Response::failure(format!("failed to start core: {error}")),
    }
}

fn stop_core_as_root(pid: u32, force: bool, data_dir: &Path) -> Response {
    if pid <= 1 {
        return Response::failure("invalid process id");
    }
    // 若进程已先一步退出，按幂等成功返回，避免误报「非受管内核」错误。
    if is_process_missing(pid) {
        return Response::success(None);
    }
    let expected_core = match managed_core(data_dir) {
        Ok(core) => core,
        Err(error) => return Response::failure(error),
    };
    // helper 以 root 运行，必须确认目标确实是受管内核，避免被借用来结束任意进程。
    // 用 -ww 保证非 tty 下命令行不被按默认列宽截断。
    let command_line = match Command::new("/bin/ps")
        .args(["-ww", "-p", &pid.to_string(), "-o", "command="])
        .output()
    {
        Ok(output) => String::from_utf8_lossy(&output.stdout).trim().to_string(),
        Err(error) => return Response::failure(format!("failed to inspect process: {error}")),
    };
    if command_line.is_empty() && is_process_missing(pid) {
        return Response::success(None);
    }
    let core = expected_core.to_string_lossy();
    // 正常二进制内核的 argv[0] 就是受管路径；若内核由解释器包装（脚本/调试构建），
    // argv[0] 会是解释器，受管路径出现在后续参数中，两种形式都认可。
    let managed_arg = format!(" {core}");
    if !command_line.starts_with(core.as_ref()) && !command_line.contains(&managed_arg) {
        return Response::failure("process is not the managed core");
    }
    let signal = if force { libc::SIGKILL } else { libc::SIGTERM };
    if unsafe { libc::kill(pid as i32, signal) } != 0 {
        if std::io::Error::last_os_error().raw_os_error() == Some(libc::ESRCH) {
            return Response::success(None);
        }
        return Response::failure("failed to signal core process");
    }
    // 短暂等待进程实际退出并被回收，避免前端立刻枚举进程时回弹为运行中。
    let deadline = Instant::now() + STOP_WAIT_TIMEOUT;
    while Instant::now() < deadline {
        if is_process_missing(pid) {
            break;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    Response::success(None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn socket_path_is_versioned_by_uid() {
        assert_eq!(
            socket_path(501),
            "/private/var/run/easytier-manager-pro-v2-501.sock"
        );
    }

    #[test]
    fn request_response_roundtrip() {
        let request = Request {
            cmd: "start".to_string(),
            argv: vec!["/tmp/core".to_string()],
            pid: 42,
            force: true,
        };
        let encoded = serde_json::to_string(&request).unwrap();
        let decoded: Request = serde_json::from_str(&encoded).unwrap();
        assert_eq!(decoded.cmd, "start");
        assert_eq!(decoded.argv, vec!["/tmp/core"]);
        assert_eq!(decoded.pid, 42);
        assert!(decoded.force);

        let response = Response::success(Some(100));
        let encoded = serde_json::to_string(&response).unwrap();
        assert_eq!(encoded, r#"{"ok":true,"pid":100}"#);
    }

    #[test]
    fn managed_core_is_resolved_from_data_dir() {
        let data_dir = std::env::temp_dir().join(format!("etm-helper-core-{}", std::process::id()));
        let core = data_dir.join("resource/current/easytier-core");
        fs::create_dir_all(core.parent().unwrap()).unwrap();
        fs::write(&core, b"fake-core").unwrap();
        assert_eq!(managed_core(&data_dir).unwrap(), core.canonicalize().unwrap());
        fs::remove_dir_all(data_dir).unwrap();
    }

    #[test]
    fn start_rejects_core_outside_managed_directory() {
        let data_dir = std::env::temp_dir().join(format!("etm-helper-reject-{}", std::process::id()));
        let core = data_dir.join("resource/current/easytier-core");
        fs::create_dir_all(core.parent().unwrap()).unwrap();
        fs::write(&core, b"fake-core").unwrap();

        let argv = vec![
            "/usr/bin/true".to_string(),
            "/tmp".to_string(),
            "info".to_string(),
            "/tmp/config.toml".to_string(),
        ];
        let response = start_core_as_root(&argv, &data_dir);
        assert!(!response.ok);
        assert_eq!(response.error.as_deref(), Some("core path is outside the managed directory"));
        fs::remove_dir_all(data_dir).unwrap();
    }
}
