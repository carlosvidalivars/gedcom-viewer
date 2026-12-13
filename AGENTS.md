# Linaje — Guía para agentes (T3 Code)

## Compilar y enviar APK de Android (descarga directa en móvil)

Cuando el usuario pida generar, compilar o enviar la APK (especialmente desde el móvil en T3 Code), **NO ejecutes `tauri android build`, `apksigner` ni `zip` manualmente**. Usa siempre el script automatizado:

1. Ejecuta el script único de compilación, versionado y limpieza:
   ```bash
   npm run android:apk -- --note "<resumen breve del cambio>" --json
   ```
   - Incrementa automáticamente la versión (`patch` por defecto; admite `--bump=minor|major|none` o `--version=X.Y.Z`) y la sincroniza en `package.json`, `src-tauri/tauri.conf.json` y `src-tauri/Cargo.toml` (actualizando también `versionCode` en Android).
   - Registra el historial de versiones en `src-tauri/android-releases.json`.
   - Firma la APK con `~/.android/debug.keystore` (conservando la misma firma para instalar como actualización en Android), verifica firma y alineación, y crea el `.zip` de respaldo.
   - Limpia automáticamente APKs/ZIPs/logs antiguos en `src-tauri/target/linaje-android/`, conservando solo las 2 últimas versiones en `src-tauri/target/linaje-android/releases/` (`--keep=N` para cambiarlo).
   - Imprime un JSON con `version`, `versionCode`, `apkPath`, `apkName`, `apkBytes`, `zipPath`, `zipName`, `zipBytes`, `removedCount` y `freedBytes`.

2. **Adjunta la APK y el ZIP directamente en esta conversación de T3 Code** (no solo un enlace local, porque en móvil no se abre):
   - Llama a `t3_attachment_prepare_upload` para `apkName` (`type: "file"`, `mimeType: "application/vnd.android.package-archive"`, `sizeBytes: apkBytes`) y para `zipName` (`type: "file"`, `mimeType: "application/zip"`, `sizeBytes: zipBytes`).
   - Sube ambos archivos con `curl -sS -X POST -H "Content-Type: <mime>" --data-binary "@<path>" "<uploadUrl>"`.
   - Envía ambos adjuntos al hilo actual con `t3_thread_send_attachments` indicando la versión (`vX.Y.Z`, `versionCode`) y el resumen del cambio.

### Comandos útiles
- `npm run android:versions` — ver el historial de versiones generadas.
- `npm run android:clean` — limpiar APKs y logs antiguos sin compilar.
