#[cfg(not(any(target_os = "macos", target_os = "android")))]
const UNAVAILABLE: &str = "El guardado de tokens requiere macOS o Android.";

#[tauri::command]
pub async fn token_storage_available(_app: tauri::AppHandle) -> Option<&'static str> {
    #[cfg(target_os = "macos")]
    return Some("macos");
    #[cfg(target_os = "android")]
    return tauri_plugin_linaje_credentials::available(&_app)
        .await
        .then_some("android");
    #[cfg(not(any(target_os = "macos", target_os = "android")))]
    None
}

#[tauri::command]
pub async fn read_github_token(
    _app: tauri::AppHandle,
    account: String,
) -> Result<Option<String>, String> {
    #[cfg(target_os = "android")]
    return tauri_plugin_linaje_credentials::request(&_app, "read", &account, None).await;
    #[cfg(not(target_os = "android"))]
    store::read(&account)
}

#[tauri::command]
pub async fn store_github_token(
    _app: tauri::AppHandle,
    account: String,
    token: String,
) -> Result<(), String> {
    #[cfg(target_os = "android")]
    return tauri_plugin_linaje_credentials::request(&_app, "write", &account, Some(&token))
        .await
        .map(|_| ());
    #[cfg(not(target_os = "android"))]
    store::write(&account, &token)
}

#[tauri::command]
pub async fn forget_github_token(_app: tauri::AppHandle, account: String) -> Result<(), String> {
    #[cfg(target_os = "android")]
    return tauri_plugin_linaje_credentials::request(&_app, "delete", &account, None)
        .await
        .map(|_| ());
    #[cfg(not(target_os = "android"))]
    store::delete(&account)
}

#[cfg(target_os = "macos")]
mod store {
    use security_framework::passwords::{
        delete_generic_password, get_generic_password, set_generic_password,
    };
    use security_framework_sys::base::errSecItemNotFound;

    const SERVICE: &str = "app.linaje.viewer.github";

    fn repository(account: &str) -> Result<(), String> {
        let valid_part = |part: &str| {
            !part.is_empty()
                && part.len() <= 100
                && !matches!(part, "." | "..")
                && part
                    .bytes()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || b"-_.".contains(&c))
        };
        if account
            .split_once('/')
            .is_some_and(|(owner, name)| valid_part(owner) && valid_part(name))
        {
            Ok(())
        } else {
            Err("El repositorio de la credencial es inválido.".into())
        }
    }

    pub(super) fn read(account: &str) -> Result<Option<String>, String> {
        repository(account)?;
        match get_generic_password(SERVICE, account) {
            Ok(bytes) => String::from_utf8(bytes)
                .map(Some)
                .map_err(|_| "La credencial del Llavero no es válida.".into()),
            Err(e) if e.code() == errSecItemNotFound => Ok(None),
            Err(_) => Err("No se pudo leer el token del Llavero.".into()),
        }
    }

    pub(super) fn write(account: &str, token: &str) -> Result<(), String> {
        repository(account)?;
        if token.is_empty() || token.len() > 1024 || !token.bytes().all(|c| c.is_ascii_graphic()) {
            return Err("El formato del token es inválido.".into());
        }
        set_generic_password(SERVICE, account, token.as_bytes())
            .map_err(|_| "No se pudo guardar el token en el Llavero.".into())
    }

    pub(super) fn delete(account: &str) -> Result<(), String> {
        repository(account)?;
        match delete_generic_password(SERVICE, account) {
            Ok(()) => Ok(()),
            Err(e) if e.code() == errSecItemNotFound => Ok(()),
            Err(_) => Err("No se pudo borrar el token del Llavero.".into()),
        }
    }
}

#[cfg(not(any(target_os = "macos", target_os = "android")))]
mod store {
    use super::UNAVAILABLE;

    pub(super) fn read(_: &str) -> Result<Option<String>, String> {
        Err(UNAVAILABLE.into())
    }
    pub(super) fn write(_: &str, _: &str) -> Result<(), String> {
        Err(UNAVAILABLE.into())
    }
    pub(super) fn delete(_: &str) -> Result<(), String> {
        Err(UNAVAILABLE.into())
    }
}
