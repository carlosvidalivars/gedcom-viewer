#![cfg(target_os = "android")]

use serde_json::{Value, json};
use tauri::{
    AppHandle, Manager, Runtime,
    plugin::{Builder, PluginHandle, TauriPlugin},
};

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("linaje-credentials")
        .setup(|app, api| {
            let handle =
                api.register_android_plugin("app.linaje.credentials", "CredentialsPlugin")?;
            app.manage(handle);
            Ok(())
        })
        .build()
}

pub async fn available<R: Runtime>(app: &AppHandle<R>) -> bool {
    app.state::<PluginHandle<R>>()
        .run_mobile_plugin_async::<Value>("available", json!({}))
        .await
        .ok()
        .and_then(|data| data["available"].as_bool())
        .unwrap_or(false)
}

pub async fn request<R: Runtime>(
    app: &AppHandle<R>,
    action: &str,
    account: &str,
    token: Option<&str>,
) -> Result<Option<String>, String> {
    let response: Value = app
        .state::<PluginHandle<R>>()
        .run_mobile_plugin_async(action, json!({ "account": account, "token": token }))
        .await
        .map_err(|_| "Android Keystore no pudo completar la operación.".to_string())?;
    Ok(response["token"].as_str().map(str::to_owned))
}
