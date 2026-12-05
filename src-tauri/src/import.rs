//! Markdown import: the native folder and file dialogs, a listing of what the person chose, and
//! reads that stay inside it. Nothing here writes: the source folder is only ever read. The notes
//! are parsed and stored by the frontend (src/lib/import).

use std::io;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use base64::Engine;
use rfd::AsyncFileDialog;
use serde::Serialize;
use tauri::{AppHandle, State, WebviewWindow};

use crate::export::{ask, relative};

/// The folder the last dialog chose (canonical): every read stays under it.
#[derive(Default)]
pub struct ImportRoot(Mutex<Option<PathBuf>>);

#[derive(Serialize, Debug, PartialEq)]
pub struct Entry {
  /// Relative to the chosen folder, `/` between names on every system.
  path: String,
  size: u64,
}

#[derive(Serialize)]
pub struct Listing {
  /// The chosen folder or file, as the person knows it.
  label: String,
  files: Vec<Entry>,
  /// One note was chosen: `files` holds it alone, and its folder is the root.
  single: bool,
}

/// More than this and the folder is likely a whole disk or home folder, not a vault.
const MAX_FILES: usize = 100_000;
/// Same limits as the frontend's: a note past 5 MB is not a note; an attachment past 25 MB is refused by the app.
const MAX_NOTE_BYTES: u64 = 5 * 1024 * 1024;
const MAX_FILE_BYTES: u64 = 25 * 1024 * 1024;

/// The launcher and the dictation panel run in other windows: only the app itself imports.
fn main_only(window: &WebviewWindow) -> Result<(), String> {
  if window.label() == "main" {
    Ok(())
  } else {
    Err("Import runs in the main window.".into())
  }
}

fn set_root(root: &ImportRoot, dir: &Path) -> Result<(), String> {
  let canonical = dir.canonicalize().map_err(|e| format!("Couldn't open {}: {e}", dir.display()))?;
  *root.0.lock().map_err(|e| e.to_string())? = Some(canonical);
  Ok(())
}

fn root_of(root: &ImportRoot) -> Result<PathBuf, String> {
  root.0.lock().map_err(|e| e.to_string())?.clone().ok_or_else(|| "Choose what to import first.".into())
}

/// Folder dialog: lists every file under the chosen folder (hidden ones and links left out). Null when cancelled.
#[tauri::command]
pub async fn import_choose_folder(app: AppHandle, window: WebviewWindow, root: State<'_, ImportRoot>) -> Result<Option<Listing>, String> {
  main_only(&window)?;
  let parent = window.clone();
  let picked = ask(&app, move || Box::pin(AsyncFileDialog::new().set_parent(&parent).set_title("Import a folder of notes").pick_folder())).await?;
  let Some(dir) = picked else { return Ok(None) };
  let walk_dir = dir.clone();
  let files = tauri::async_runtime::spawn_blocking(move || list_files(&walk_dir)).await.map_err(|e| e.to_string())??;
  set_root(&root, &dir)?;
  Ok(Some(Listing { label: dir.to_string_lossy().into_owned(), files, single: false }))
}

/// File dialog for one note: its folder becomes the root, so the files it shows can be read. Null when cancelled.
#[tauri::command]
pub async fn import_choose_file(app: AppHandle, window: WebviewWindow, root: State<'_, ImportRoot>) -> Result<Option<Listing>, String> {
  main_only(&window)?;
  let parent = window.clone();
  let picked = ask(&app, move || {
    Box::pin(AsyncFileDialog::new().set_parent(&parent).set_title("Import a note").add_filter("Markdown", &["md", "markdown"]).pick_file())
  })
  .await?;
  let Some(file) = picked else { return Ok(None) };
  let (Some(dir), Some(name)) = (file.parent(), file.file_name().and_then(|n| n.to_str())) else {
    return Err("That file can't be read.".into());
  };
  let size = std::fs::metadata(&file).map_err(|e| format!("Couldn't read {name}: {e}"))?.len();
  set_root(&root, dir)?;
  Ok(Some(Listing { label: file.to_string_lossy().into_owned(), files: vec![Entry { path: name.to_string(), size }], single: true }))
}

/// The texts of these notes (UTF-8; a broken byte becomes �). Null for one that is missing, too big or outside the root.
#[tauri::command]
pub async fn import_read_texts(window: WebviewWindow, root: State<'_, ImportRoot>, paths: Vec<String>) -> Result<Vec<Option<String>>, String> {
  main_only(&window)?;
  let base = root_of(&root)?;
  tauri::async_runtime::spawn_blocking(move || {
    paths.iter().map(|p| read_under(&base, p, MAX_NOTE_BYTES).ok().map(|b| String::from_utf8_lossy(&b).into_owned())).collect()
  })
  .await
  .map_err(|e| e.to_string())
}

/// One file's bytes as base64; null when it is missing, too big or outside the root.
#[tauri::command]
pub async fn import_read_file(window: WebviewWindow, root: State<'_, ImportRoot>, path: String) -> Result<Option<String>, String> {
  main_only(&window)?;
  let base = root_of(&root)?;
  tauri::async_runtime::spawn_blocking(move || read_under(&base, &path, MAX_FILE_BYTES).ok().map(|b| base64::engine::general_purpose::STANDARD.encode(b)))
    .await
    .map_err(|e| e.to_string())
}

/// Every file under `dir`, sorted. Hidden names (`.obsidian`, `.git`, `.trash`) and symbolic links are left out.
fn list_files(dir: &Path) -> Result<Vec<Entry>, String> {
  let mut out = Vec::new();
  let mut pending = vec![(dir.to_path_buf(), String::new())];
  while let Some((folder, prefix)) = pending.pop() {
    let entries = match std::fs::read_dir(&folder) {
      Ok(entries) => entries,
      // A folder that can't be opened (permissions) is skipped; the chosen one itself must open.
      Err(e) if !prefix.is_empty() => {
        log::warn!("import: skipped {}: {e}", folder.display());
        continue;
      }
      Err(e) => return Err(format!("Couldn't open {}: {e}", folder.display())),
    };
    for entry in entries.flatten() {
      let Some(name) = entry.file_name().to_str().map(str::to_string) else { continue };
      if name.starts_with('.') {
        continue;
      }
      let Ok(kind) = entry.file_type() else { continue };
      let path = if prefix.is_empty() { name } else { format!("{prefix}/{name}") };
      if kind.is_dir() {
        pending.push((entry.path(), path));
      } else if kind.is_file() {
        out.push(Entry { path, size: entry.metadata().map(|m| m.len()).unwrap_or(0) });
        if out.len() > MAX_FILES {
          return Err(format!("This folder holds more than {MAX_FILES} files. Choose the folder of your notes, not one above it."));
        }
      }
    }
  }
  out.sort_by(|a, b| a.path.cmp(&b.path));
  Ok(out)
}

/// The bytes of `path` (relative to `base`), refused when it leaves `base` (also through a link) or is over `max`.
fn read_under(base: &Path, path: &str, max: u64) -> io::Result<Vec<u8>> {
  let rel = relative(path).map_err(|e| io::Error::new(io::ErrorKind::InvalidInput, e))?;
  let target = base.join(rel).canonicalize()?;
  if !target.starts_with(base) {
    return Err(io::Error::new(io::ErrorKind::PermissionDenied, "outside the chosen folder"));
  }
  let meta = std::fs::metadata(&target)?;
  if !meta.is_file() || meta.len() > max {
    return Err(io::Error::new(io::ErrorKind::InvalidData, "not a file, or too big"));
  }
  std::fs::read(target)
}

#[cfg(test)]
mod tests {
  use super::*;

  fn scratch(tag: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("annoto-import-test-{tag}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir.canonicalize().unwrap()
  }

  #[test]
  fn lists_files_with_slashes_and_skips_hidden_ones() {
    let base = scratch("list");
    std::fs::create_dir_all(base.join("Projects/Deep")).unwrap();
    std::fs::create_dir_all(base.join(".obsidian")).unwrap();
    std::fs::write(base.join("Projects/Deep/Atlas.md"), "# Atlas").unwrap();
    std::fs::write(base.join("Home.md"), "hi").unwrap();
    std::fs::write(base.join(".obsidian/app.json"), "{}").unwrap();
    std::fs::write(base.join(".DS_Store"), "x").unwrap();
    let files = list_files(&base).unwrap();
    assert_eq!(files, vec![Entry { path: "Home.md".into(), size: 2 }, Entry { path: "Projects/Deep/Atlas.md".into(), size: 7 }]);
    std::fs::remove_dir_all(base).unwrap();
  }

  #[test]
  fn reads_only_inside_the_root_and_under_the_limit() {
    let base = scratch("read");
    let outside = base.parent().unwrap().join(format!("annoto-import-outside-{}.md", std::process::id()));
    std::fs::write(&outside, "secret").unwrap();
    std::fs::create_dir_all(base.join("a")).unwrap();
    std::fs::write(base.join("a/note.md"), "hello").unwrap();
    assert_eq!(read_under(&base, "a/note.md", 100).unwrap(), b"hello");
    assert!(read_under(&base, "a/note.md", 2).is_err(), "over the limit");
    assert!(read_under(&base, "a", 100).is_err(), "a folder is not a file");
    assert!(read_under(&base, "../x.md", 100).is_err());
    assert!(read_under(&base, outside.to_str().unwrap(), 100).is_err());
    #[cfg(unix)]
    {
      std::os::unix::fs::symlink(&outside, base.join("link.md")).unwrap();
      assert!(read_under(&base, "link.md", 100).is_err(), "a link out of the folder");
    }
    std::fs::remove_file(outside).unwrap();
    std::fs::remove_dir_all(base).unwrap();
  }
}
