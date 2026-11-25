mod credentials;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(target_os = "android")]
    let builder = builder.plugin(tauri_plugin_linaje_credentials::init());
    builder
        .invoke_handler(tauri::generate_handler![
            credentials::token_storage_available,
            credentials::read_github_token,
            credentials::store_github_token,
            credentials::forget_github_token,
        ])
        .run(tauri::generate_context!())
        .expect("No se pudo iniciar Linaje");
}
