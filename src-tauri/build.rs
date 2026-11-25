fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "token_storage_available",
            "read_github_token",
            "store_github_token",
            "forget_github_token",
        ]),
    ))
    .expect("No se pudieron generar los permisos de Linaje");
}
