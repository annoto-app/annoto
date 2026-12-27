//! Updates from GitHub Releases (tauri-plugin-updater). The window asks once at launch; when a newer
//! signed release exists it shows a row. Downloading and restarting are two commands: the person can go
//! back to writing while the first runs, and only the second, asked for in sight, ends the app.
//! Where to look and the public key that checks each download are in tauri.conf.json → plugins.updater.
use std::sync::Mutex;

use serde::Serialize;
use tauri::{ipc::Channel, AppHandle, State};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::listen::ListenState;

const RECORDING: &str = "Stop the recording first, then update.";

/// The release that is downloaded and checked, waiting for the restart.
#[derive(Default)]
pub struct ReadyUpdate(Mutex<Option<(Update, Vec<u8>)>>);

/// Bytes so far, and all of them when the server says how many.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Progress {
  done: u64,
  total: Option<u64>,
}

/// Counts chunks, and speaks only when a whole percent more is in (each megabyte without a total):
/// a download arrives in thousands of chunks.
#[derive(Default)]
struct Meter {
  done: u64,
  told: Option<u64>,
}

impl Meter {
  fn add(&mut self, chunk: usize, total: Option<u64>) -> Option<Progress> {
    self.done += chunk as u64;
    let step = match total {
      Some(total) if total > 0 => self.done * 100 / total,
      _ => self.done / 1_000_000,
    };
    if self.told == Some(step) {
      return None;
    }
    self.told = Some(step);
    Some(Progress { done: self.done, total })
  }
}

/// The newer version on offer, if any.
#[tauri::command]
pub async fn update_check(app: AppHandle) -> Result<Option<String>, String> {
  let update = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())?;
  Ok(update.map(|u| u.version))
}

/// Downloads the newer version and checks its signature. Nothing is installed yet.
#[tauri::command]
pub async fn update_download(
  app: AppHandle,
  ready: State<'_, ReadyUpdate>,
  on_progress: Channel<Progress>,
) -> Result<(), String> {
  let update = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())?;
  let update = update.ok_or("This is already the newest version.")?;
  let have = ready.0.lock().map_err(|e| e.to_string())?.as_ref().is_some_and(|(u, _)| u.version == update.version);
  if have {
    return Ok(()); // downloaded before, and the restart was put off or refused
  }
  let mut meter = Meter::default();
  let bytes = update
    .download(
      |chunk, total| {
        if let Some(progress) = meter.add(chunk, total) {
          let _ = on_progress.send(progress);
        }
      },
      || {},
    )
    .await
    .map_err(|e| e.to_string())?;
  *ready.0.lock().map_err(|e| e.to_string())? = Some((update, bytes));
  Ok(())
}

/// Installs what `update_download` left and restarts into it. Refused while a meeting is recording: the
/// restart would cut the recording short (on Windows the installer quits the app on its own).
#[tauri::command]
pub async fn update_restart(app: AppHandle, listen: State<'_, ListenState>, ready: State<'_, ReadyUpdate>) -> Result<(), String> {
  if listen.is_recording() {
    return Err(RECORDING.into());
  }
  {
    let ready = ready.0.lock().map_err(|e| e.to_string())?;
    let (update, bytes) = ready.as_ref().ok_or("The update is not downloaded yet.")?;
    update.install(bytes).map_err(|e| e.to_string())?;
  }
  crate::listen::summary::stop_all();
  app.restart()
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn tells_each_percent_once() {
    let mut meter = Meter::default();
    let told: Vec<u64> = (0..1000).filter_map(|_| meter.add(10, Some(10_000))).map(|p| p.done).collect();
    assert_eq!(told.len(), 101); // 0% to 100%
    assert_eq!(told.last(), Some(&10_000));
  }

  #[test]
  fn tells_each_megabyte_when_the_size_is_unknown() {
    let mut meter = Meter::default();
    let told = (0..30).filter_map(|_| meter.add(100_000, None)).count();
    assert_eq!(told, 4); // the start, then 1, 2 and 3 MB
  }
}
