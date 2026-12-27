//! AI connection settings (spec 2026-10-18 §6.4/§6.6): the MCP port, the two bearer
//! tokens (full / feed-only) and the accounts that fill the Home (ai_accounts.rs). Owned by Rust and kept
//! in `<app config dir>/ai.json` (0600 on Unix) — never in the webview's localStorage.

use crate::ai_accounts::{from_command, Account};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU16, Ordering};
use std::sync::Mutex;

pub const DEFAULT_PORT: u16 = 47821;
pub const DEFAULT_INTERVAL_MIN: u32 = 60;
const MIN_INTERVAL_MIN: u32 = 5;
const MAX_INTERVAL_MIN: u32 = 240;
const FILE: &str = "ai.json";

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiSettings {
  pub port: u16,
  pub full_token: String,
  pub feed_token: String,
  /// Before accounts: one command line. Read once, into `accounts` (load_or_create).
  #[serde(default)]
  pub refresh_command: String,
  pub interval_min: u32,
  #[serde(default)]
  pub accounts: Vec<Account>,
}

pub fn new_token() -> String {
  let mut bytes = [0u8; 32];
  getrandom::getrandom(&mut bytes).expect("OS random source unavailable");
  bytes.iter().map(|b| format!("{b:02x}")).collect()
}

pub fn clamp_interval(minutes: u32) -> u32 {
  minutes.clamp(MIN_INTERVAL_MIN, MAX_INTERVAL_MIN)
}

/// Write a file readable only by the current user (it holds bearer tokens).
pub fn write_private(path: &Path, contents: &str) -> std::io::Result<()> {
  #[cfg(unix)]
  {
    use std::io::Write;
    use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
    let mut f = std::fs::OpenOptions::new().write(true).create(true).truncate(true).mode(0o600).open(path)?;
    f.set_permissions(std::fs::Permissions::from_mode(0o600))?;
    f.write_all(contents.as_bytes())
  }
  #[cfg(not(unix))]
  {
    std::fs::write(path, contents)
  }
}

pub fn save(dir: &Path, settings: &AiSettings) -> std::io::Result<()> {
  std::fs::create_dir_all(dir)?;
  let json = serde_json::to_string_pretty(settings).map_err(std::io::Error::other)?;
  write_private(&dir.join(FILE), &json)
}

/// Read `ai.json`, or create it (fresh tokens, defaults) when missing or unreadable.
pub fn load_or_create(dir: &Path) -> AiSettings {
  if let Ok(raw) = std::fs::read_to_string(dir.join(FILE)) {
    match serde_json::from_str::<AiSettings>(&raw) {
      Ok(s) if s.refresh_command.trim().is_empty() => return s,
      Ok(old) => {
        let accounts = from_command(&old.refresh_command, new_token()).into_iter().chain(old.accounts).collect();
        let moved = AiSettings { refresh_command: String::new(), accounts, ..old };
        if let Err(e) = save(dir, &moved) {
          log::error!("could not write ai.json: {e}");
        }
        return moved;
      }
      Err(e) => log::error!("ai.json unreadable, regenerating: {e}"),
    }
  }
  let fresh = AiSettings {
    port: DEFAULT_PORT,
    full_token: new_token(),
    feed_token: new_token(),
    refresh_command: String::new(),
    interval_min: DEFAULT_INTERVAL_MIN,
    accounts: vec![],
  };
  if let Err(e) = save(dir, &fresh) {
    log::error!("could not write ai.json: {e}");
  }
  fresh
}

/// Shared by the MCP endpoint, the refresh runner and the settings commands.
pub struct AiState {
  pub dir: PathBuf,
  settings: Mutex<AiSettings>,
  /// Port the MCP endpoint actually bound (0 = not listening).
  pub bound_port: AtomicU16,
}

impl AiState {
  pub fn new(dir: PathBuf, settings: AiSettings) -> Self {
    Self { dir, settings: Mutex::new(settings), bound_port: AtomicU16::new(0) }
  }

  pub fn snapshot(&self) -> AiSettings {
    self.settings.lock().unwrap_or_else(|e| e.into_inner()).clone()
  }

  /// Apply a change, persist it, and return the new settings.
  pub fn update(&self, change: impl FnOnce(&mut AiSettings)) -> Result<AiSettings, String> {
    let mut guard = self.settings.lock().unwrap_or_else(|e| e.into_inner());
    change(&mut guard);
    save(&self.dir, &guard).map_err(|e| e.to_string())?;
    Ok(guard.clone())
  }

  pub fn endpoint(&self) -> Option<String> {
    match self.bound_port.load(Ordering::SeqCst) {
      0 => None,
      port => Some(format!("http://127.0.0.1:{port}/mcp")),
    }
  }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiSettingsView {
  endpoint: Option<String>,
  full_token: String,
  interval_min: u32,
}

fn view(state: &AiState, s: AiSettings) -> AiSettingsView {
  AiSettingsView {
    endpoint: state.endpoint(),
    full_token: s.full_token,
    interval_min: s.interval_min,
  }
}

#[tauri::command]
pub fn ai_settings_get(state: tauri::State<'_, AiState>) -> AiSettingsView {
  view(&state, state.snapshot())
}

#[tauri::command]
pub fn ai_settings_set(
  state: tauri::State<'_, AiState>,
  interval_min: u32,
) -> Result<AiSettingsView, String> {
  let s = state.update(|s| s.interval_min = clamp_interval(interval_min))?;
  Ok(view(&state, s))
}

#[tauri::command]
pub fn ai_regenerate_tokens(state: tauri::State<'_, AiState>) -> Result<AiSettingsView, String> {
  let s = state.update(|s| {
    s.full_token = new_token();
    s.feed_token = new_token();
    s.accounts.iter_mut().for_each(|a| a.token = new_token());
  })?;
  Ok(view(&state, s))
}

#[cfg(test)]
mod tests {
  use super::*;

  fn temp_dir(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("annoto-ai-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    dir
  }

  #[test]
  fn settings_created_once_with_distinct_tokens() {
    let dir = temp_dir("create");
    let first = load_or_create(&dir);
    let second = load_or_create(&dir);
    assert_eq!(first, second);
    assert_ne!(first.full_token, first.feed_token);
    assert_eq!(first.full_token.len(), 64);
    assert!(first.full_token.chars().all(|c| c.is_ascii_hexdigit()));
    assert_eq!(first.port, DEFAULT_PORT);
    assert_eq!(first.interval_min, DEFAULT_INTERVAL_MIN);
    assert_eq!(first.accounts, vec![]);
  }

  #[test]
  fn an_earlier_refresh_command_moves_into_an_account_once() {
    let dir = temp_dir("move");
    let old = AiSettings { refresh_command: "my-ai refresh".into(), ..load_or_create(&dir) };
    save(&dir, &old).unwrap();
    let moved = load_or_create(&dir);
    assert_eq!((moved.refresh_command.as_str(), moved.accounts.len(), moved.accounts[0].command.as_str()), ("", 1, "my-ai refresh"));
    assert_eq!(moved.full_token, old.full_token);
    assert_eq!(load_or_create(&dir), moved);
  }

  #[test]
  fn corrupt_file_is_replaced() {
    let dir = temp_dir("corrupt");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join(FILE), "{not json").unwrap();
    let s = load_or_create(&dir);
    assert_eq!(s.full_token.len(), 64);
  }

  #[cfg(unix)]
  #[test]
  fn settings_file_is_private() {
    use std::os::unix::fs::PermissionsExt;
    let dir = temp_dir("private");
    load_or_create(&dir);
    let mode = std::fs::metadata(dir.join(FILE)).unwrap().permissions().mode();
    assert_eq!(mode & 0o777, 0o600);
  }

  #[test]
  fn interval_is_clamped() {
    assert_eq!(clamp_interval(1), 5);
    assert_eq!(clamp_interval(15), 15);
    assert_eq!(clamp_interval(999), 240);
  }
}
