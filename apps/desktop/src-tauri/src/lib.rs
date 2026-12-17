/// Starts the app. The window loads the built web frontend (../dist); all business logic stays in
/// the shared TypeScript packages and the NestJS API, so this file should stay small.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running the desktop app");
}
