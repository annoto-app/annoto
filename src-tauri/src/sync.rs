//! Sync (plan 3, spec 2026-11-07 §6): the Mac talks to the self-hosted server through Rust, because the
//! webview's origin (`tauri://localhost`) gets no CORS answer from it. The server address and its password
//! live in a private `<app config dir>/sync.json`; the webview sees the address only, and asks Rust to send
//! each request. Bodies are JSON text holding ciphertext: nothing here sees a note.

use base64::Engine;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use crate::ai_settings::write_private;

const FILE: &str = "sync.json";
/// A pull page holds at most 32 MiB of base64 (protocol.ts MAX_PULL_BYTES), plus its JSON.
pub const MAX_ANSWER_BYTES: usize = 64 * 1024 * 1024;
/// Same limits as the browser's transport (transport.ts REQUEST_TIMEOUT_MS / TRANSFER_TIMEOUT_MS).
const REQUEST_TIMEOUT: Duration = Duration::from_secs(30);
const TRANSFER_TIMEOUT: Duration = Duration::from_secs(120);
pub const NOT_CONFIGURED: &str = "not-configured";

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct SyncConfig {
  pub url: String,
  pub password: String,
}

/// What the webview sees of the config: never the password.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct SyncConfigView {
  pub url: String,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct SyncAnswer {
  pub status: u16,
  pub body: String,
}

/// `https://…`, or plain http to this machine only (a test server). No credentials in the URL, no trailing `/`.
pub fn normalize_server_url(raw: &str) -> Result<String, String> {
  let url = reqwest::Url::parse(raw.trim()).map_err(|_| "That is not a server address".to_string())?;
  let host = url.host_str().unwrap_or_default();
  let local = matches!(host, "127.0.0.1" | "localhost");
  let ok_scheme = url.scheme() == "https" || (url.scheme() == "http" && local);
  if !ok_scheme || host.is_empty() {
    return Err("Use the server's https address".into());
  }
  if !url.username().is_empty() || url.password().is_some() || url.query().is_some() || url.fragment().is_some() {
    return Err("Give the address alone, without a login or a query".into());
  }
  Ok(url.as_str().trim_end_matches('/').to_string())
}

pub fn load(dir: &Path) -> Option<SyncConfig> {
  std::fs::read_to_string(dir.join(FILE)).ok().and_then(|raw| serde_json::from_str(&raw).ok())
}

pub fn save(dir: &Path, config: &SyncConfig) -> std::io::Result<()> {
  std::fs::create_dir_all(dir)?;
  let json = serde_json::to_string_pretty(config).map_err(std::io::Error::other)?;
  write_private(&dir.join(FILE), &json)
}

pub fn clear(dir: &Path) -> std::io::Result<()> {
  match std::fs::remove_file(dir.join(FILE)) {
    Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e),
    _ => Ok(()),
  }
}

/// The person-facing reason a request failed: `timeout: …` or `network: …`, which the transport reads as
/// offline. Never the error's own text: it can hold the address.
fn describe(e: &reqwest::Error) -> String {
  if e.is_timeout() {
    "timeout: the server did not answer in time".into()
  } else {
    "network: can't reach the server".into()
  }
}

fn check_request(method: &str, path: &str) -> Result<reqwest::Method, String> {
  if !path.starts_with("/api/") || path.contains("..") || path.contains('#') {
    return Err("Sync requests go to /api/ only".into());
  }
  match method {
    "GET" => Ok(reqwest::Method::GET),
    "PUT" => Ok(reqwest::Method::PUT),
    "POST" => Ok(reqwest::Method::POST),
    _ => Err("Sync requests are GET, PUT or POST".into()),
  }
}

/// One request to the server with the config's login. Any status comes back as an answer; the transport maps
/// 204/401/409. Fails on a network error, a time-out, or an answer over `max_bytes`.
pub async fn send(
  client: &reqwest::Client,
  config: &SyncConfig,
  method: &str,
  path: &str,
  body: Option<String>,
  timeout: Duration,
  max_bytes: usize,
) -> Result<SyncAnswer, String> {
  let method = check_request(method, path)?;
  let login = base64::engine::general_purpose::STANDARD.encode(format!("annoto:{}", config.password));
  let mut req = client.request(method, format!("{}{path}", config.url)).timeout(timeout).header("Authorization", format!("Basic {login}"));
  if let Some(body) = body {
    req = req.header("Content-Type", "application/json").body(body);
  }
  let mut res = req.send().await.map_err(|e| describe(&e))?;
  let too_big = || format!("The server's answer is over {} MiB", max_bytes / (1024 * 1024));
  if res.content_length().is_some_and(|n| n > max_bytes as u64) {
    return Err(too_big());
  }
  let status = res.status().as_u16();
  let mut bytes = Vec::new();
  while let Some(chunk) = res.chunk().await.map_err(|e| describe(&e))? {
    if bytes.len() + chunk.len() > max_bytes {
      return Err(too_big());
    }
    bytes.extend_from_slice(&chunk);
  }
  Ok(SyncAnswer { status, body: String::from_utf8_lossy(&bytes).into_owned() })
}

pub struct SyncState {
  dir: PathBuf,
  config: Mutex<Option<SyncConfig>>,
  client: reqwest::Client,
}

impl SyncState {
  pub fn new(dir: PathBuf) -> Self {
    let config = load(&dir);
    // No redirects: a redirect would carry the login to another place.
    let client = reqwest::Client::builder().redirect(reqwest::redirect::Policy::none()).build().unwrap_or_default();
    Self { dir, config: Mutex::new(config), client }
  }

  fn config(&self) -> Option<SyncConfig> {
    self.config.lock().ok().and_then(|c| c.clone())
  }

  fn set(&self, next: Option<SyncConfig>) -> Result<(), String> {
    let mut slot = self.config.lock().map_err(|_| "Sync settings are busy".to_string())?;
    match &next {
      Some(c) => save(&self.dir, c),
      None => clear(&self.dir),
    }
    .map_err(|e| format!("Couldn't save the sync settings: {e}"))?;
    *slot = next;
    Ok(())
  }
}

#[tauri::command]
pub fn sync_config_get(state: tauri::State<'_, SyncState>) -> Option<SyncConfigView> {
  state.config().map(|c| SyncConfigView { url: c.url })
}

/// Probe `GET /api/rev` with a new address and password; keep them only when the server says 200.
#[tauri::command]
pub async fn sync_connect(state: tauri::State<'_, SyncState>, url: String, password: String) -> Result<SyncAnswer, String> {
  if password.is_empty() {
    return Err("Enter the server password".into());
  }
  let config = SyncConfig { url: normalize_server_url(&url)?, password };
  let answer = send(&state.client, &config, "GET", "/api/rev", None, REQUEST_TIMEOUT, MAX_ANSWER_BYTES).await?;
  if answer.status == 200 {
    state.set(Some(config))?;
  }
  Ok(answer)
}

#[tauri::command]
pub fn sync_config_clear(state: tauri::State<'_, SyncState>) -> Result<(), String> {
  state.set(None)
}

#[tauri::command]
pub async fn sync_request(
  state: tauri::State<'_, SyncState>,
  method: String,
  path: String,
  body: Option<String>,
  transfer: bool,
) -> Result<SyncAnswer, String> {
  let config = state.config().ok_or(NOT_CONFIGURED)?;
  let timeout = if transfer { TRANSFER_TIMEOUT } else { REQUEST_TIMEOUT };
  send(&state.client, &config, &method, &path, body, timeout, MAX_ANSWER_BYTES).await
}

/// The copies of the notes taken before sync started (`annoto-before-sync-*.db`, src/lib/sync/backup.ts). They keep
/// every recording and image of that moment, also those deleted since.
fn is_backup(name: &str) -> bool {
  name.starts_with("annoto-before-sync-") && name.ends_with(".db")
}

/// Deletes those copies from `dir`; how many went.
fn delete_backups(dir: &Path) -> Result<usize, String> {
  let mut deleted = 0;
  for entry in std::fs::read_dir(dir).map_err(|e| e.to_string())? {
    let path = entry.map_err(|e| e.to_string())?.path();
    if path.is_file() && path.file_name().and_then(|n| n.to_str()).is_some_and(is_backup) {
      std::fs::remove_file(&path).map_err(|e| e.to_string())?;
      deleted += 1;
    }
  }
  Ok(deleted)
}

/// Settings › Sync › Delete this copy. It takes no path, so the window cannot point it at any other file.
#[tauri::command]
pub fn sync_backups_delete(state: tauri::State<'_, SyncState>) -> Result<usize, String> {
  delete_backups(&state.dir)
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn deleting_backups_removes_only_the_copies_taken_before_sync() {
    let dir = temp_dir("backups");
    for name in ["annoto.db", "annoto-before-sync-2026-11-28T09-55-07.db", "annoto-before-sync-2026-11-30T20-01-12.db", "notes.db", "sync.json"] {
      std::fs::write(dir.join(name), b"x").unwrap();
    }
    std::fs::create_dir(dir.join("annoto-before-sync-folder.db")).unwrap();

    assert_eq!(delete_backups(&dir).unwrap(), 2);

    let mut left: Vec<String> = std::fs::read_dir(&dir).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
    left.sort();
    assert_eq!(left, ["annoto-before-sync-folder.db", "annoto.db", "notes.db", "sync.json"]);
    let _ = std::fs::remove_dir_all(&dir);
  }

  fn temp_dir(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("annoto-sync-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
  }

  fn config(url: String) -> SyncConfig {
    SyncConfig { url, password: "correct horse battery".into() }
  }

  /// Answer one request with `status` and a body the handler builds from the request; returns the base URL.
  fn serve(status: u16, reply: impl FnOnce(&mut tiny_http::Request) -> Vec<u8> + Send + 'static) -> String {
    let server = tiny_http::Server::http("127.0.0.1:0").unwrap();
    let port = server.server_addr().to_ip().unwrap().port();
    std::thread::spawn(move || {
      if let Ok(mut req) = server.recv() {
        let body = reply(&mut req);
        let _ = req.respond(tiny_http::Response::from_data(body).with_status_code(status));
      }
    });
    format!("http://127.0.0.1:{port}")
  }

  fn run(cfg: &SyncConfig, method: &str, path: &str, body: Option<String>, timeout: Duration, max: usize) -> Result<SyncAnswer, String> {
    let client = reqwest::Client::new();
    tauri::async_runtime::block_on(send(&client, cfg, method, path, body, timeout, max))
  }

  #[test]
  fn the_config_round_trips_in_a_private_file_and_clears() {
    let dir = temp_dir("config");
    let cfg = config("https://notes.example.com".into());
    save(&dir, &cfg).unwrap();
    assert_eq!(load(&dir), Some(cfg));
    #[cfg(unix)]
    {
      use std::os::unix::fs::PermissionsExt;
      let mode = std::fs::metadata(dir.join(FILE)).unwrap().permissions().mode();
      assert_eq!(mode & 0o777, 0o600);
    }
    clear(&dir).unwrap();
    assert_eq!(load(&dir), None);
    clear(&dir).unwrap(); // clearing twice is fine
  }

  #[test]
  fn normalize_server_url_accepts_https_and_local_http_only() {
    assert_eq!(normalize_server_url(" https://box.example.ts.net/ ").unwrap(), "https://box.example.ts.net");
    assert_eq!(normalize_server_url("https://x.example/annoto/").unwrap(), "https://x.example/annoto");
    assert_eq!(normalize_server_url("http://127.0.0.1:8790").unwrap(), "http://127.0.0.1:8790");
    assert_eq!(normalize_server_url("http://localhost:8790/").unwrap(), "http://localhost:8790");
    for bad in ["http://box.lan", "http://192.168.1.2", "ftp://x", "file:///etc", "", "https://", "https://u:p@x.example", "https://x.example/?a=1"] {
      assert!(normalize_server_url(bad).is_err(), "{bad} must be refused");
    }
  }

  #[test]
  fn send_carries_the_login_and_the_body_and_returns_status_and_text() {
    let url = serve(200, |req| {
      let auth = req.headers().iter().find(|h| h.field.equiv("Authorization")).map(|h| h.value.to_string()).unwrap_or_default();
      let mut body = String::new();
      req.as_reader().read_to_string(&mut body).unwrap();
      format!("{} {} {auth} {body}", req.method(), req.url()).into_bytes()
    });
    let answer = run(&config(url), "POST", "/api/push", Some("{\"a\":1}".into()), Duration::from_secs(5), 1 << 20).unwrap();
    let login = base64::engine::general_purpose::STANDARD.encode("annoto:correct horse battery");
    assert_eq!(answer, SyncAnswer { status: 200, body: format!("POST /api/push Basic {login} {{\"a\":1}}") });
  }

  #[test]
  fn send_returns_a_non_2xx_status_as_an_answer() {
    let url = serve(204, |_| Vec::new());
    assert_eq!(run(&config(url), "GET", "/api/vault", None, Duration::from_secs(5), 1 << 20).unwrap(), SyncAnswer { status: 204, body: String::new() });
    let url = serve(401, |_| b"Sign in".to_vec());
    assert_eq!(run(&config(url), "GET", "/api/rev", None, Duration::from_secs(5), 1 << 20).unwrap().status, 401);
  }

  #[test]
  fn send_refuses_paths_outside_the_api_and_odd_methods() {
    let cfg = config("http://127.0.0.1:9".into());
    for (m, p) in [("GET", "/index.html"), ("GET", "/api/../x"), ("DELETE", "/api/vault"), ("GET", "api/rev")] {
      assert!(run(&cfg, m, p, None, Duration::from_secs(1), 1).is_err(), "{m} {p} must be refused");
    }
  }

  #[test]
  fn send_reports_a_dead_server_as_network_and_a_silent_one_as_timeout() {
    let err = run(&config("http://127.0.0.1:9".into()), "GET", "/api/rev", None, Duration::from_secs(5), 1 << 20).unwrap_err();
    assert!(err.starts_with("network"), "{err}");
    let server = tiny_http::Server::http("127.0.0.1:0").unwrap();
    let port = server.server_addr().to_ip().unwrap().port();
    std::thread::spawn(move || {
      let _held = server.recv(); // never answers
      std::thread::sleep(Duration::from_secs(3));
    });
    let err = run(&config(format!("http://127.0.0.1:{port}")), "GET", "/api/rev", None, Duration::from_millis(300), 1 << 20).unwrap_err();
    assert!(err.starts_with("timeout"), "{err}");
  }

  #[test]
  fn send_refuses_an_answer_over_the_limit() {
    let url = serve(200, |_| vec![b'x'; 4096]);
    let err = run(&config(url), "GET", "/api/pull?since=0", None, Duration::from_secs(5), 1024).unwrap_err();
    assert!(err.contains("over"), "{err}");
  }

  #[test]
  fn the_view_never_holds_the_password() {
    let view = SyncConfigView { url: config("https://x.example".into()).url };
    assert!(!serde_json::to_string(&view).unwrap().contains("horse"));
  }
}
