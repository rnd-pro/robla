//! Robla Editor: the robla production editor (`robla avatar-editor`) in its own window. The editor server keeps
//! serving agents over MCP and the page while the window is open; closing the app stops it. The generic shell is
//! the symbiote-desktop plugin (symbiote-ui); everything specific to robla is here.

use serde::Deserialize;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use symbiote_desktop::supervisor::{ServiceConfig, Supervisor};
use symbiote_desktop::{settings, shell_env, visibility, DesktopExt, PARENT_PID_ENV};
use tauri::Manager;

/// `~/.robla/desktop.json`; the command line and ROBLA_DESKTOP_* variables take precedence.
#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Settings {
    folders: Vec<String>,
    robla_root: Option<String>,
    node: Option<String>,
}

const NO_FOLDER: &str = "No character folder. Open the app with one: open -a \"Robla Editor\" --args /path/to/character, or list folders in ~/.robla/desktop.json.";
const SETTINGS_FILE: &str = ".robla/desktop.json";

fn home() -> PathBuf {
    PathBuf::from(std::env::var("HOME").unwrap_or_default())
}

/// The character folders: the app's arguments, ROBLA_DESKTOP_FOLDERS (separated by ':'), or the settings.
fn folders(settings: &Settings) -> Vec<String> {
    let arguments: Vec<String> = std::env::args()
        .skip(1)
        .filter(|argument| !argument.starts_with('-'))
        .collect();
    if !arguments.is_empty() {
        return arguments;
    }
    if let Ok(list) = std::env::var("ROBLA_DESKTOP_FOLDERS") {
        return list
            .split(':')
            .filter(|folder| !folder.is_empty())
            .map(str::to_string)
            .collect();
    }
    settings.folders.clone()
}

/// The robla the editor runs from: ROBLA_DESKTOP_ROOT, the settings, the copy bundled with the app
/// (`runtime/robla`, staged by desktop/scripts/stage-runtime.mjs), or the checkout of a development build.
fn robla_root(settings: &Settings, bundled: Option<&Path>) -> PathBuf {
    std::env::var("ROBLA_DESKTOP_ROOT")
        .ok()
        .or_else(|| settings.robla_root.clone())
        .map(PathBuf::from)
        .or_else(|| bundled.map(|runtime| runtime.join("robla")).filter(|root| root.join("bin/robla.js").is_file()))
        .unwrap_or_else(|| PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../.."))
}

/// The Node.js that runs the editor: the settings, the binary bundled with the app, or the login shell's PATH.
fn node_program(settings: &Settings, bundled: Option<&Path>, path: &str) -> Option<PathBuf> {
    settings
        .node
        .as_ref()
        .map(PathBuf::from)
        .or_else(|| bundled.map(|runtime| runtime.join("node/bin/node")).filter(|node| node.is_file()))
        .or_else(|| shell_env::find_program(path, "node"))
}

/// Asks for a character folder with the system's folder dialog (macOS), when the app was opened without one.
fn choose_folder() -> Option<String> {
    let output = std::process::Command::new("osascript")
        .args(["-e", "POSIX path of (choose folder with prompt \"Choose a character folder for the Robla Editor\")"])
        .output()
        .ok()?;
    let folder = String::from_utf8_lossy(&output.stdout).trim().trim_end_matches('/').to_string();
    (output.status.success() && !folder.is_empty()).then_some(folder)
}

/// Keeps the chosen folders in the settings, so the next start opens them; other settings stay as they are.
fn remember_folders(folders: &[String]) {
    let file = home().join(SETTINGS_FILE);
    let mut settings: serde_json::Value = settings::load_json(&file);
    if !settings.is_object() {
        settings = serde_json::json!({});
    }
    settings["folders"] = serde_json::json!(folders);
    let _ = std::fs::create_dir_all(file.parent().unwrap_or(&file));
    if let Ok(text) = serde_json::to_string_pretty(&settings) {
        let _ = std::fs::write(&file, text + "\n");
    }
}

fn show_status(window: &tauri::WebviewWindow, text: &str) {
    let text = serde_json::to_string(text).unwrap_or_default();
    let _ = window.eval(&format!("(document.getElementById('status') ?? document.body.appendChild(document.createElement('p'))).textContent = {text}"));
}

pub fn run() {
    let settings: Settings = settings::load_json(&home().join(SETTINGS_FILE));
    let folders = folders(&settings);
    let path = shell_env::merged_path();

    tauri::Builder::default()
        .plugin(symbiote_desktop::init())
        .setup(move |app| {
            let window = app.get_webview_window("main").expect("the main window");
            visibility::keep_drawing_when_covered(&window);
            let bundled = app.path().resource_dir().ok().map(|resources| resources.join("runtime"));
            let root = robla_root(&settings, bundled.as_deref());
            let Some(node) = node_program(&settings, bundled.as_deref(), &path) else {
                show_status(&window, "Node.js was not found in the app or the login shell's PATH; set \"node\" in ~/.robla/desktop.json.");
                return Ok(());
            };
            eprintln!("robla editor: {} with {}", root.display(), node.display());
            let mut folders = folders.clone();
            if folders.is_empty() {
                show_status(&window, "Choose a character folder");
                match choose_folder() {
                    Some(folder) => {
                        folders.push(folder);
                        remember_folders(&folders);
                    }
                    None => {
                        show_status(&window, NO_FOLDER);
                        return Ok(());
                    }
                }
            }
            let mut args = vec![root.join("bin/robla.js").display().to_string(), "avatar-editor".into()];
            args.extend(folders.iter().cloned());
            args.push("--json".into());
            let supervisor = Supervisor::new(ServiceConfig {
                id: "robla avatar-editor".into(),
                program: node,
                args,
                cwd: Some(root.clone()),
                env: vec![("PATH".into(), path.clone())],
                parent_pid_env: Some(PARENT_PID_ENV.into()),
                health_path: "/health".into(),
                startup_timeout: Duration::from_secs(30),
                max_restarts: 5,
                restart_window: Duration::from_secs(120),
            });
            app.services().add(Arc::clone(&supervisor));
            let shown = Mutex::new(None::<String>);
            let view = window.clone();
            supervisor.on_change(move |status| {
                if let Some(url) = &status.url {
                    let mut shown = shown.lock().unwrap();
                    if shown.as_deref() != Some(url) {
                        if let Ok(parsed) = url.parse() {
                            let _ = view.navigate(parsed);
                        }
                        *shown = Some(url.clone());
                    }
                }
                if status.state == "failed" {
                    show_status(&view, status.last_error.as_deref().unwrap_or("the editor stopped"));
                }
            });
            std::thread::spawn(move || {
                if let Err(error) = supervisor.start() {
                    eprintln!("robla editor: {error}");
                }
            });
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("the app starts");
}
