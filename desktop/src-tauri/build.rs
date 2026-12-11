fn main() {
    // The app's own commands get permissions, so the capability can allow them to the page the editor server serves.
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&["capture_webview", "service_status"]),
    ))
    .expect("the app manifest builds");
}
