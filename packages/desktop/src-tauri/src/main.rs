#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::net::{Ipv4Addr, TcpListener, TcpStream};
#[cfg(debug_assertions)]
use std::path::PathBuf;
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};

#[cfg(not(debug_assertions))]
use tauri::path::BaseDirectory;
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_shell::process::{CommandChild, CommandEvent};
use tauri_plugin_shell::ShellExt;

/// The Bun backend child. Keeping it in Tauri state lets the exit handler stop
/// it, and `kill_on_drop` covers the paths where the process unwinds instead.
struct BackendChild(Mutex<Option<CommandChild>>);

fn free_port() -> std::io::Result<u16> {
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
    Ok(listener.local_addr()?.port())
}

fn wait_for_port(port: u16) -> bool {
    let deadline = Instant::now() + Duration::from_secs(20);
    while Instant::now() < deadline {
        if TcpStream::connect((Ipv4Addr::LOCALHOST, port)).is_ok() {
            return true;
        }
        thread::sleep(Duration::from_millis(100));
    }
    false
}

fn stop_backend(app: &tauri::AppHandle) {
    if let Some(state) = app.try_state::<BackendChild>() {
        if let Ok(mut running) = state.0.lock() {
            if let Some(child) = running.take() {
                let _ = child.kill();
            }
        }
    }
}

#[cfg(not(debug_assertions))]
async fn check_for_updates(app: tauri::AppHandle) {
    use tauri_plugin_dialog::DialogExt;
    use tauri_plugin_updater::UpdaterExt;

    let exit_app = app.clone();
    let updater = match app
        .updater_builder()
        .on_before_exit(move || {
            // Windows kills the app with process::exit after starting the
            // installer, so the normal exit handler will not stop the Bun
            // child before its files are replaced.
            stop_backend(&exit_app);
        })
        .build()
    {
        Ok(updater) => updater,
        Err(error) => {
            eprintln!("[updater] could not configure updater: {error}");
            return;
        }
    };

    let update = match updater.check().await {
        Ok(Some(update)) => update,
        Ok(None) => return,
        Err(error) => {
            eprintln!("[updater] check failed: {error}");
            return;
        }
    };

    let message = format!(
        "Yutooob {} is available. Install it now?\n\nYutooob will close while the installer runs.",
        update.version
    );
    let install_app = app.clone();
    app.dialog()
        .message(message)
        .title("Yutooob update available")
        .buttons(tauri_plugin_dialog::MessageDialogButtons::OkCancelCustom(
            "Install update".to_string(),
            "Not now".to_string(),
        ))
        .show(move |accepted| {
            if accepted {
                tauri::async_runtime::spawn(async move {
                    install_update(install_app, update).await;
                });
            }
        });
}

#[cfg(not(debug_assertions))]
async fn install_update(app: tauri::AppHandle, update: tauri_plugin_updater::Update) {
    if let Err(error) = update
        .download_and_install(|_chunk_length, _content_length| {}, || {})
        .await
    {
        eprintln!("[updater] install failed: {error}");
        return;
    }

    app.restart();
}

fn main() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            let database = data_dir.join("yutooob.db");
            let port = free_port()?;

            #[cfg(debug_assertions)]
            let (backend_dir, frontend_dir, command) = {
                let repo = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../..");
                (
                    repo.join("packages/backend"),
                    repo.join("packages/frontend/dist"),
                    app.shell().command("bun"),
                )
            };

            #[cfg(not(debug_assertions))]
            let (backend_dir, frontend_dir, command) = {
                let backend_dir = app.path().resolve("backend", BaseDirectory::Resource)?;
                let frontend_dir = app.path().resolve("frontend", BaseDirectory::Resource)?;
                let command = app.shell().sidecar("yutooob-bun")?;
                (backend_dir, frontend_dir, command)
            };

            #[cfg(debug_assertions)]
            let entry = backend_dir.join("dist/index.js");
            #[cfg(not(debug_assertions))]
            let entry = backend_dir.join("dist/server/index.js");
            let envs = vec![
                ("NODE_ENV", "production".to_string()),
                ("YUTOOOB_LOCAL", "true".to_string()),
                ("HOST", "127.0.0.1".to_string()),
                ("PORT", port.to_string()),
                ("DATABASE_PATH", database.to_string_lossy().to_string()),
                ("FRONTEND_DIR", frontend_dir.to_string_lossy().to_string()),
                ("RUN_MIGRATIONS", "true".to_string()),
                ("LOG_LEVEL", "info".to_string()),
            ];

            let (mut receiver, child) = command
                .args([
                    "--max-http-header-size=65536",
                    entry.to_string_lossy().as_ref(),
                ])
                .current_dir(&backend_dir)
                .envs(envs)
                .set_process_group(true)
                .kill_on_drop(true)
                .spawn()?;

            tauri::async_runtime::spawn(async move {
                while let Some(event) = receiver.recv().await {
                    match event {
                        CommandEvent::Stdout(line) | CommandEvent::Stderr(line) => {
                            eprintln!("[backend] {}", String::from_utf8_lossy(&line));
                        }
                        CommandEvent::Terminated(payload) => {
                            eprintln!("[backend] exited: {payload:?}");
                        }
                        _ => {}
                    }
                }
            });

            if !wait_for_port(port) {
                return Err("Bun backend did not start accepting connections".into());
            }

            app.manage(BackendChild(Mutex::new(Some(child))));

            WebviewWindowBuilder::new(
                app,
                "main",
                WebviewUrl::External(format!("http://127.0.0.1:{port}").parse()?),
            )
            .title("Yutooob")
            .inner_size(1280.0, 800.0)
            .min_inner_size(960.0, 600.0)
            .build()?;

            #[cfg(not(debug_assertions))]
            {
                let handle = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    check_for_updates(handle).await;
                });
            }

            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Yutooob");

    app.run(|app_handle, event| {
        if let tauri::RunEvent::Exit = event {
            stop_backend(app_handle);
        }
    });
}
