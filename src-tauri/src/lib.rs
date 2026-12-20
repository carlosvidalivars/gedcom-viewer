mod credentials;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default().plugin(tauri_plugin_opener::init());
    #[cfg(target_os = "android")]
    let builder = builder.plugin(tauri_plugin_linaje_credentials::init());
    // Identify native map requests while preserving Android detection in the UI.
    let mut context = tauri::generate_context!();
    for window in &mut context.config_mut().app.windows {
        window.user_agent = Some(format!(
            "Linaje/{} ({}; app.linaje.viewer)",
            env!("CARGO_PKG_VERSION"),
            std::env::consts::OS
        ));
    }
    builder
        .invoke_handler(tauri::generate_handler![
            credentials::token_storage_available,
            credentials::read_github_token,
            credentials::store_github_token,
            credentials::forget_github_token,
        ])
        .run(context)
        .expect("No se pudo iniciar Linaje");
}
