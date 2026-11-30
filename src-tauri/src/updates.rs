//! Updates from GitHub Releases (tauri-plugin-updater). The window asks once at launch; when a newer
//! signed release exists it shows a row, and one click downloads, installs and restarts Annoto.
//! Where to look and the public key that checks each download are in tauri.conf.json → plugins.updater.
use tauri::{AppHandle, State};
use tauri_plugin_updater::UpdaterExt;

use crate::listen::ListenState;

/// The newer version on offer, if any.
#[tauri::command]
pub async fn update_check(app: AppHandle) -> Result<Option<String>, String> {
  let update = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())?;
  Ok(update.map(|u| u.version))
}

/// Installs the newer version and restarts into it. Refused while a meeting is recording: the
/// restart would cut the recording short (on Windows the installer quits the app on its own).
#[tauri::command]
pub async fn update_install(app: AppHandle, listen: State<'_, ListenState>) -> Result<(), String> {
  if listen.is_recording() {
    return Err("Stop the recording first, then update.".into());
  }
  let update = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())?;
  let Some(update) = update else { return Ok(()) };
  update.download_and_install(|_, _| {}, || {}).await.map_err(|e| e.to_string())?;
  crate::listen::summary::stop_all();
  app.restart()
}
