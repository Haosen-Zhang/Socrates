use std::io::{BufRead, BufReader};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
#[cfg(target_os = "macos")]
use tauri::menu::{AboutMetadata, Menu, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder};
use tauri::{Emitter, Manager, RunEvent, State, WebviewWindowBuilder};
use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_dialog::DialogExt;

const HANDSHAKE_PROTOCOL: &str = "socrates-sidecar/1";

#[derive(Clone, serde::Serialize)]
struct SidecarHandshake {
    port: u16,
    token: String,
}

#[derive(Default)]
struct SidecarState {
    handshake: Mutex<Option<SidecarHandshake>>,
    child: Mutex<Option<Child>>,
}

#[tauri::command]
fn sidecar_handshake(state: State<SidecarState>) -> Option<SidecarHandshake> {
    state.handshake.lock().unwrap().clone()
}

// Never pass a caller-controlled URL to the webview builder. Only a canonical
// local conversation identifier may select the initial screen of a window.
fn conversation_label(link: &str) -> Option<String> {
    let (kind, id) = link.strip_prefix("socrates://")?.split_once('/')?;
    if !matches!(kind, "work" | "session" | "room")
        || uuid::Uuid::parse_str(id).ok()?.to_string() != id
    {
        return None;
    }
    Some(format!("conversation-{kind}-{id}"))
}

fn present_conversation(app: &tauri::AppHandle, link: &str) -> Result<(), String> {
    let label = conversation_label(link).ok_or("invalid_conversation_link")?;
    if let Some(window) = app.get_webview_window(&label) {
        let _ = window.unminimize();
        window.set_focus().map_err(|e| e.to_string())?;
        return app
            .emit_to(label.as_str(), "conversation-navigate", link)
            .map_err(|e| e.to_string());
    }
    let mut config = app
        .config()
        .app
        .windows
        .first()
        .ok_or("window_config_missing")?
        .clone();
    config.label = label;
    WebviewWindowBuilder::from_config(app, &config)
        .map_err(|e| e.to_string())?
        .devtools(false)
        .build()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

// Constructing a WebView synchronously in a Windows IPC callback can deadlock.
#[tauri::command]
async fn open_conversation_window(app: tauri::AppHandle, link: String) -> Result<(), String> {
    present_conversation(&app, &link)
}

fn route_link(app: tauri::AppHandle, urls: Vec<tauri::Url>) {
    if let Some(url) = urls
        .into_iter()
        .find(|url| conversation_label(url.as_str()).is_some())
    {
        tauri::async_runtime::spawn(async move {
            if let Err(e) = present_conversation(&app, url.as_str()) {
                eprintln!("Could not show conversation: {e}");
            }
        });
    }
}

// Only the system save dialog chooses the path. A webview cannot silently
// overwrite an existing file or write to a supplied path.
#[tauri::command]
async fn save_conversation_markdown(app: tauri::AppHandle, text: String) -> Result<bool, String> {
    use std::io::Write;
    if text.len() > 16 * 1024 * 1024 {
        return Err("studio_transcript_limit".into());
    }
    let Some(chosen) = app
        .dialog()
        .file()
        .add_filter("Markdown", &["md"])
        .set_file_name("Socrates.md")
        .blocking_save_file()
    else {
        return Ok(false);
    };
    let mut path = chosen.into_path().map_err(|e| e.to_string())?;
    if path.extension().is_none() {
        path.set_extension("md");
    }
    if !path
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("md"))
    {
        return Err("markdown_only".into());
    }
    let mut file = std::fs::File::create_new(path).map_err(|e| e.to_string())?;
    file.write_all(text.as_bytes()).map_err(|e| e.to_string())?;
    Ok(true)
}

fn parse_handshake(line: &str) -> Option<SidecarHandshake> {
    let v: serde_json::Value = serde_json::from_str(line).ok()?;
    if v["protocol"] != HANDSHAKE_PROTOCOL {
        return None;
    }
    let port = u16::try_from(v["port"].as_u64()?).ok()?;
    let token = v["token"].as_str()?.to_string();
    if port == 0 || token.is_empty() {
        return None;
    }
    Some(SidecarHandshake { port, token })
}

#[cfg(all(target_os = "macos", not(debug_assertions)))]
fn sidecar_command() -> std::io::Result<Command> {
    // Resolve relative to the installed bundle, including paths containing spaces.
    // Never search PATH or a checkout for code in a production Mac app.
    let executable = std::env::current_exe()?;
    let macos = executable.parent().ok_or_else(|| {
        std::io::Error::new(std::io::ErrorKind::NotFound, "missing app directory")
    })?;
    let mut command = Command::new(macos.join("bun"));
    command
        .current_dir(macos.join("../Resources/engine"))
        .args(["--no-env-file", "--no-install", "./index.js"]);
    Ok(command)
}

#[cfg(not(all(target_os = "macos", not(debug_assertions))))]
fn sidecar_command() -> std::io::Result<Command> {
    let entry = concat!(env!("CARGO_MANIFEST_DIR"), "/../../sidecar/src/index.ts");
    let mut command = Command::new("bun");
    command.arg("run").arg(entry);
    Ok(command)
}

fn spawn_sidecar(app: tauri::AppHandle) {
    let child = sidecar_command().and_then(|mut command| {
        command
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit())
            .spawn()
    });
    let mut child = match child {
        Ok(c) => c,
        Err(e) => {
            eprintln!("failed to spawn sidecar: {e}");
            return;
        }
    };
    let stdout = child.stdout.take().expect("sidecar stdout is piped");
    *app.state::<SidecarState>().child.lock().unwrap() = Some(child);
    std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            let state = app.state::<SidecarState>();
            let mut handshake = state.handshake.lock().unwrap();
            if handshake.is_none() {
                if let Some(h) = parse_handshake(&line) {
                    *handshake = Some(h);
                    continue;
                }
            }
            // Discard any other stdout. It can contain sensitive runtime data.
        }
    });
}

/// 原生应用菜单：`Socrates > Settings…`（⌘,）发出 `menu://settings`，
/// 前端据此聚焦**同一个** Settings overlay 实例，不新建窗口。
/// 非 macOS 平台保留系统默认菜单，快捷键仍由前端的 Ctrl+, 覆盖。
#[cfg(target_os = "macos")]
fn build_menu(app: &tauri::AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let settings = MenuItemBuilder::with_id("settings", "Settings…")
        .accelerator("CmdOrCtrl+,")
        .build(app)?;
    let app_menu = SubmenuBuilder::new(app, "Socrates")
        .item(&PredefinedMenuItem::about(
            app,
            Some("About Socrates"),
            Some(AboutMetadata::default()),
        )?)
        .separator()
        .item(&settings)
        .separator()
        .item(&PredefinedMenuItem::services(app, None)?)
        .separator()
        .item(&PredefinedMenuItem::hide(app, None)?)
        .item(&PredefinedMenuItem::hide_others(app, None)?)
        .item(&PredefinedMenuItem::show_all(app, None)?)
        .separator()
        .item(&PredefinedMenuItem::quit(app, None)?)
        .build()?;
    // 保留编辑菜单，否则 WebView 里的复制/粘贴快捷键在 macOS 上会失效
    let edit_menu = SubmenuBuilder::new(app, "Edit")
        .item(&PredefinedMenuItem::undo(app, None)?)
        .item(&PredefinedMenuItem::redo(app, None)?)
        .separator()
        .item(&PredefinedMenuItem::cut(app, None)?)
        .item(&PredefinedMenuItem::copy(app, None)?)
        .item(&PredefinedMenuItem::paste(app, None)?)
        .item(&PredefinedMenuItem::select_all(app, None)?)
        .build()?;
    Menu::with_items(app, &[&app_menu, &edit_menu])
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _| {
            // The deep-link plugin has already routed any supplied conversation.
            if args.iter().any(|arg| conversation_label(arg).is_some()) {
                return;
            }
            if let Some(window) = app
                .get_webview_window("main")
                .or_else(|| app.webview_windows().into_values().next())
            {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(SidecarState::default())
        .invoke_handler(tauri::generate_handler![
            sidecar_handshake,
            open_conversation_window,
            save_conversation_markdown
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            #[cfg(target_os = "macos")]
            {
                app.set_menu(build_menu(&handle)?)?;
            }
            spawn_sidecar(handle.clone());
            if let Some(urls) = app.deep_link().get_current()? {
                route_link(handle.clone(), urls);
            }
            app.deep_link()
                .on_open_url(move |event| route_link(handle.clone(), event.urls()));
            Ok(())
        })
        .on_menu_event(|app, event| {
            if event.id() == "settings" {
                if let Some(window) = app
                    .webview_windows()
                    .values()
                    .find(|w| w.is_focused().unwrap_or(false))
                {
                    let _ = app.emit_to(window.label(), "menu://settings", ());
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                if let Some(mut child) = app.state::<SidecarState>().child.lock().unwrap().take() {
                    let _ = child.kill();
                }
            }
        });
}

#[cfg(test)]
mod tests {
    use super::conversation_label;
    #[test]
    fn only_local_conversation_links_open_windows() {
        let id = "1f3d8ffe-1ddb-4156-ab05-1f1d74293e71";
        for kind in ["work", "room", "session"] {
            assert_eq!(
                conversation_label(&format!("socrates://{kind}/{id}")),
                Some(format!("conversation-{kind}-{id}"))
            );
        }
        for invalid in [
            "https://work/",
            "socrates://file/",
            "socrates://work/../",
            "socrates://work/?",
        ] {
            assert!(conversation_label(&format!("{invalid}{id}")).is_none());
        }
        assert!(conversation_label(&format!("socrates://work/{id}?run=1")).is_none());
    }
}
