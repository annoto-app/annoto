//! Markdown export (issue #32): the native save and folder dialogs, and writes that land only
//! inside the folder the person chose in one of them. The Markdown itself is made in the
//! frontend (src/lib/export); this side only puts bytes on disk.

use std::future::Future;
use std::io;
use std::path::{Component, Path, PathBuf};
use std::pin::Pin;
use std::sync::Mutex;

use base64::Engine;
use rfd::{AsyncFileDialog, FileHandle};
use tauri::{AppHandle, State, WebviewWindow};

/// The folder the last dialog chose: every write goes under it, nowhere else.
#[derive(Default)]
pub struct ExportRoot(Mutex<Option<PathBuf>>);

pub(crate) type Pending = Pin<Box<dyn Future<Output = Option<FileHandle>> + Send>>;

/// Opens a dialog on the main thread (AppKit and GTK want it there) and waits for it off it,
/// as tauri-plugin-dialog does.
pub(crate) async fn ask(app: &AppHandle, open: impl FnOnce() -> Pending + Send + 'static) -> Result<Option<PathBuf>, String> {
  let (tx, rx) = std::sync::mpsc::channel();
  app
    .run_on_main_thread(move || {
      let pending = open();
      std::thread::spawn(move || {
        let _ = tx.send(tauri::async_runtime::block_on(pending));
      });
    })
    .map_err(|e| e.to_string())?;
  let picked = tauri::async_runtime::spawn_blocking(move || rx.recv().ok().flatten()).await.map_err(|e| e.to_string())?;
  Ok(picked.map(|f| f.path().to_path_buf()))
}

/// The launcher and the dictation panel run in other windows: only the app itself exports.
fn main_only(window: &WebviewWindow) -> Result<(), String> {
  if window.label() == "main" {
    Ok(())
  } else {
    Err("Export runs in the main window.".into())
  }
}

fn set_root(root: &ExportRoot, dir: PathBuf) -> Result<(), String> {
  *root.0.lock().map_err(|e| e.to_string())? = Some(dir);
  Ok(())
}

/// Save dialog for one note. Its folder becomes the export root; returns the file's name, or null when cancelled.
#[tauri::command]
pub async fn export_choose_file(app: AppHandle, window: WebviewWindow, root: State<'_, ExportRoot>, name: String) -> Result<Option<String>, String> {
  main_only(&window)?;
  let parent = window.clone();
  let picked = ask(&app, move || {
    Box::pin(AsyncFileDialog::new().set_parent(&parent).set_title("Export as Markdown").set_file_name(name).add_filter("Markdown", &["md"]).save_file())
  })
  .await?;
  let Some(path) = picked else { return Ok(None) };
  let path = with_md_extension(path);
  let (Some(dir), Some(file)) = (path.parent(), path.file_name().and_then(|f| f.to_str())) else {
    return Err("That place can't hold a file.".into());
  };
  let file = file.to_string();
  set_root(&root, dir.to_path_buf())?;
  Ok(Some(file))
}

/// Folder dialog for the whole workspace: makes `name` inside the chosen folder (`name 2` when it is
/// taken, so nothing already there is overwritten) and returns its full path, or null when cancelled.
#[tauri::command]
pub async fn export_choose_folder(app: AppHandle, window: WebviewWindow, root: State<'_, ExportRoot>, name: String) -> Result<Option<String>, String> {
  main_only(&window)?;
  if Path::new(&name).components().count() != 1 || relative(&name).is_err() {
    return Err(format!("Not a folder name: {name}"));
  }
  let parent = window.clone();
  let picked = ask(&app, move || {
    Box::pin(AsyncFileDialog::new().set_parent(&parent).set_title("Export everything to…").set_can_create_directories(true).pick_folder())
  })
  .await?;
  let Some(base) = picked else { return Ok(None) };
  let dir = fresh_dir(&base, &name).map_err(|e| format!("Couldn't make the export folder: {e}"))?;
  let shown = dir.to_string_lossy().into_owned();
  set_root(&root, dir)?;
  Ok(Some(shown))
}

/// One file of the export at `path` (relative to the root): `text` as UTF-8, or `base64` bytes.
#[tauri::command]
pub async fn export_write(window: WebviewWindow, root: State<'_, ExportRoot>, path: String, text: Option<String>, base64: Option<String>) -> Result<(), String> {
  main_only(&window)?;
  let base = root.0.lock().map_err(|e| e.to_string())?.clone().ok_or("Choose where to export first.")?;
  let bytes = match (text, base64) {
    (Some(text), None) => text.into_bytes(),
    (None, Some(data)) => base64::engine::general_purpose::STANDARD.decode(data).map_err(|e| format!("{path} is damaged: {e}"))?,
    _ => return Err("Nothing to write.".into()),
  };
  write_under(&base, &path, &bytes).map_err(|e| format!("Couldn't write {path}: {e}"))
}

/// Shows the exported file or folder in the system's file manager.
#[tauri::command]
pub fn export_reveal(window: WebviewWindow, root: State<'_, ExportRoot>, path: Option<String>) -> Result<(), String> {
  main_only(&window)?;
  let base = root.0.lock().map_err(|e| e.to_string())?.clone().ok_or("Nothing exported yet.")?;
  let target = match path {
    Some(p) => base.join(relative(&p)?),
    None => base,
  };
  tauri_plugin_opener::reveal_item_in_dir(target).map_err(|e| e.to_string())
}

/// `path` as plain names below the root: no `..`, no absolute path, no drive.
pub(crate) fn relative(path: &str) -> Result<PathBuf, String> {
  let p = Path::new(path);
  if path.is_empty() || !p.components().all(|c| matches!(c, Component::Normal(_))) {
    return Err(format!("Not a path inside the export: {path}"));
  }
  Ok(p.to_path_buf())
}

fn write_under(base: &Path, path: &str, bytes: &[u8]) -> io::Result<()> {
  let target = base.join(relative(path).map_err(|e| io::Error::new(io::ErrorKind::InvalidInput, e))?);
  if let Some(dir) = target.parent() {
    std::fs::create_dir_all(dir)?;
  }
  std::fs::write(target, bytes)
}

/// `base/name`, or `base/name 2`, `name 3`… when taken: an export never writes into an earlier one.
fn fresh_dir(base: &Path, name: &str) -> io::Result<PathBuf> {
  for n in 1..1000 {
    let dir = base.join(if n == 1 { name.to_string() } else { format!("{name} {n}") });
    match std::fs::create_dir(&dir) {
      Ok(()) => return Ok(dir),
      Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
      Err(e) => return Err(e),
    }
  }
  Err(io::Error::new(io::ErrorKind::AlreadyExists, "too many exports with this name"))
}

/// A name typed without an extension still saves as Markdown.
fn with_md_extension(path: PathBuf) -> PathBuf {
  if path.extension().is_some() {
    path
  } else {
    path.with_extension("md")
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  fn scratch(tag: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("annoto-export-test-{tag}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
  }

  #[test]
  fn relative_accepts_plain_names_only() {
    assert!(relative("Page/Note.md").is_ok());
    assert!(relative("attachments/shot-1b2c3d4e.png").is_ok());
    for bad in ["", "../escape.md", "Page/../../x.md", "/etc/passwd", "./x.md"] {
      assert!(relative(bad).is_err(), "{bad} must be refused");
    }
  }

  #[test]
  fn write_under_creates_folders_and_stays_inside() {
    let base = scratch("write");
    write_under(&base, "Daily Note/2026-12-04.md", b"# Hi").unwrap();
    assert_eq!(std::fs::read(base.join("Daily Note/2026-12-04.md")).unwrap(), b"# Hi");
    assert!(write_under(&base, "../outside.md", b"x").is_err());
    assert!(!base.parent().unwrap().join("outside.md").exists());
    std::fs::remove_dir_all(base).unwrap();
  }

  #[test]
  fn fresh_dir_never_reuses_an_existing_folder() {
    let base = scratch("fresh");
    let first = fresh_dir(&base, "Annoto export").unwrap();
    let second = fresh_dir(&base, "Annoto export").unwrap();
    assert_eq!(first.file_name().unwrap(), "Annoto export");
    assert_eq!(second.file_name().unwrap(), "Annoto export 2");
    std::fs::remove_dir_all(base).unwrap();
  }

  #[test]
  fn adds_md_only_when_the_name_has_no_extension() {
    assert_eq!(with_md_extension(PathBuf::from("/tmp/Dune")), PathBuf::from("/tmp/Dune.md"));
    assert_eq!(with_md_extension(PathBuf::from("/tmp/Dune.md")), PathBuf::from("/tmp/Dune.md"));
    assert_eq!(with_md_extension(PathBuf::from("/tmp/Dune.markdown")), PathBuf::from("/tmp/Dune.markdown"));
  }
}
