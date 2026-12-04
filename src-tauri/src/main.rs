// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(target_os = "macos")]
    {
        let args: Vec<String> = std::env::args().collect();
        if let Some(index) = args.iter().position(|arg| arg == "--macos-helper") {
            let socket = args.get(index + 1).cloned().unwrap_or_default();
            let uid = args
                .get(index + 2)
                .and_then(|value| value.parse::<u32>().ok())
                .unwrap_or(0);
            let expected_core = args.get(index + 3).cloned().unwrap_or_default();
            app_lib::run_macos_helper(&socket, uid, &expected_core);
            return;
        }
    }
    app_lib::run();
}
