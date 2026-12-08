// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(target_os = "macos")]
    {
        let args: Vec<String> = std::env::args().collect();
        // 在系统授权上下文中运行：fork + setsid 出独立 session 的 root helper，
        // 父进程立即退出，避免 helper 随授权上下文一起被回收。
        if let Some(index) = args.iter().position(|arg| arg == "--macos-helper-spawn") {
            let socket = args.get(index + 1).cloned().unwrap_or_default();
            let Some(uid) = args
                .get(index + 2)
                .and_then(|value| value.parse::<u32>().ok())
            else {
                eprintln!("invalid macOS helper spawn uid");
                return;
            };
            let data_dir = args.get(index + 3).cloned().unwrap_or_default();
            app_lib::spawn_macos_helper(&socket, uid, &data_dir);
            return;
        }
        // helper 自身的常驻服务模式。
        if let Some(index) = args.iter().position(|arg| arg == "--macos-helper") {
            let socket = args.get(index + 1).cloned().unwrap_or_default();
            let Some(uid) = args
                .get(index + 2)
                .and_then(|value| value.parse::<u32>().ok())
            else {
                eprintln!("invalid macOS helper uid");
                return;
            };
            let data_dir = args.get(index + 3).cloned().unwrap_or_default();
            app_lib::run_macos_helper(&socket, uid, &data_dir);
            return;
        }
    }
    app_lib::run();
}
