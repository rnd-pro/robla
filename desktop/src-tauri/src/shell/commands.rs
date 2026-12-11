//! The commands the page may call (`window.__TAURI__.core.invoke`).

use super::capture::{self, Rect, Snapshot};
use super::supervisor::{Status, Supervisor};
use std::sync::Arc;

/// A snapshot of the calling window's page, or of a region of it.
#[tauri::command]
pub async fn capture_webview(
    webview: tauri::Webview,
    rect: Option<Rect>,
) -> Result<Snapshot, String> {
    tauri::async_runtime::spawn_blocking(move || capture::capture(&webview, rect))
        .await
        .map_err(|error| error.to_string())?
}

/// The supervised service's state.
#[tauri::command]
pub fn service_status(supervisor: tauri::State<'_, Arc<Supervisor>>) -> Status {
    supervisor.status()
}
