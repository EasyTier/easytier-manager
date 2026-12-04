//! macOS 一次性提权 helper。
//!
//! 首次启动时通过系统授权拉起一个常驻 root 进程，随后应用通过本地 Unix socket
//! 请求启动/停止内核，避免每次连接都弹授权框。AppleScript 的
//! `with administrator privileges` 没有凭据缓存，所以必须有一个长期存活的
//! root 进程来复用那一次授权。
//!
//! 安全约束：
//! - socket 位于 root 可写的 /private/var/run，创建后 chown 给当前用户并设为 0600，
//!   只有该用户能连接。
//! - 启动请求中的内核路径必须与安装时传入的受管路径一致，helper 不执行任意命令。

use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::os::unix::fs::PermissionsExt;
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Duration;

const IO_TIMEOUT: Duration = Duration::from_secs(2);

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

fn socket_path(uid: u32) -> String {
    format!("/private/var/run/easytier-manager-pro-{uid}.sock")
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
fn ensure_helper(data_dir: &Path) -> Result<String, String> {
    let uid = unsafe { libc::getuid() };
    let socket = socket_path(uid);
    if is_alive(&socket) {
        return Ok(socket);
    }

    let exe = std::env::current_exe()
        .map_err(|error| format!("failed to locate application executable: {error}"))?;
    let core = ensure_managed_core(data_dir)?;
    let lines = [
        "on run argv",
        "set helperPath to quoted form of item 1 of argv",
        "set socketPath to quoted form of item 2 of argv",
        "set uidText to item 3 of argv",
        "set corePath to quoted form of item 4 of argv",
        "set commandLine to \"/usr/bin/nohup \" & helperPath & \" --macos-helper \" & socketPath & \" \" & uidText & \" \" & corePath & \" >/dev/null 2>&1 &\"",
        "do shell script commandLine with administrator privileges",
        "end run",
    ];
    crate::run_osascript(
        &lines,
        &[
            exe.to_string_lossy().to_string(),
            socket.clone(),
            uid.to_string(),
            core.to_string_lossy().to_string(),
        ],
    )
    .map_err(|error| format!("failed to authorize macOS helper: {error}"))?;

    for _ in 0..50 {
        if is_alive(&socket) {
            return Ok(socket);
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    Err("macOS helper did not become ready after authorization".to_string())
}

fn ensure_managed_core(data_dir: &Path) -> Result<PathBuf, String> {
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

/// 由 main 在检测到 `--macos-helper` 时调用，进入常驻 root 服务模式。
pub fn run_macos_helper(socket: &str, uid: u32, expected_core: &str) {
    if socket.is_empty() || uid == 0 || expected_core.is_empty() {
        eprintln!("invalid macOS helper arguments");
        return;
    }
    if let Err(error) = serve(socket, uid, expected_core) {
        eprintln!("macOS helper exited: {error}");
    }
}

fn serve(socket: &str, uid: u32, expected_core: &str) -> Result<(), String> {
    let expected_core = Path::new(expected_core)
        .canonicalize()
        .map_err(|error| format!("invalid managed core path: {error}"))?;
    let path = Path::new(socket);
    if path.exists() {
        fs::remove_file(path)
            .map_err(|error| format!("failed to remove stale helper socket: {error}"))?;
    }
    let listener = UnixListener::bind(path)
        .map_err(|error| format!("failed to bind helper socket: {error}"))?;
    fs::set_permissions(path, fs::Permissions::from_mode(0o600))
        .map_err(|error| format!("failed to set helper socket permissions: {error}"))?;
    let c_path = std::ffi::CString::new(socket.as_bytes())
        .map_err(|error| format!("invalid helper socket path: {error}"))?;
    if unsafe { libc::chown(c_path.as_ptr(), uid, 0) } != 0 {
        return Err("failed to assign helper socket to the console user".to_string());
    }

    for stream in listener.incoming() {
        match stream {
            Ok(stream) => handle(stream, &expected_core),
            Err(error) => eprintln!("macOS helper connection failed: {error}"),
        }
    }
    Ok(())
}

fn handle(mut stream: UnixStream, expected_core: &Path) {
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
        "start" => start_core_as_root(&request.argv, expected_core),
        "stop" => stop_core_as_root(request.pid, request.force, expected_core),
        _ => Response::failure("unknown helper command"),
    };
    if let Err(error) = serde_json::to_writer(&mut stream, &response) {
        eprintln!("macOS helper failed to write response: {error}");
        return;
    }
    let _ = stream.write_all(b"\n");
    let _ = stream.flush();
}

fn start_core_as_root(argv: &[String], expected_core: &Path) -> Response {
    if argv.len() < 4 {
        return Response::failure("invalid start arguments");
    }
    let core = match Path::new(&argv[0]).canonicalize() {
        Ok(core) => core,
        Err(error) => return Response::failure(format!("invalid core path: {error}")),
    };
    if core != expected_core {
        return Response::failure("core path is outside the managed directory");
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
        Ok(child) => Response::success(Some(child.id())),
        Err(error) => Response::failure(format!("failed to start core: {error}")),
    }
}

fn stop_core_as_root(pid: u32, force: bool, expected_core: &Path) -> Response {
    if pid <= 1 {
        return Response::failure("invalid process id");
    }
    // helper 以 root 运行，必须确认目标确实是受管内核，避免被借用来结束任意进程。
    let command_line = match Command::new("/bin/ps")
        .args(["-p", &pid.to_string(), "-o", "command="])
        .output()
    {
        Ok(output) => String::from_utf8_lossy(&output.stdout).trim().to_string(),
        Err(error) => return Response::failure(format!("failed to inspect process: {error}")),
    };
    let core = expected_core.to_string_lossy();
    if !command_line.starts_with(core.as_ref()) {
        return Response::failure("process is not the managed core");
    }
    let signal = if force { libc::SIGKILL } else { libc::SIGTERM };
    if unsafe { libc::kill(pid as i32, signal) } != 0 {
        return Response::failure("failed to signal core process");
    }
    Response::success(None)
}
