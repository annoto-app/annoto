//! Annoto's MCP endpoint (spec 2026-10-18 §6.4): Streamable HTTP on loopback, JSON
//! responses only. Rust checks Host/Origin and the bearer token, then hands the raw
//! JSON-RPC body to the main webview (`mcp://request`), whose TypeScript handler runs
//! the tool against the stores and answers through `mcp_reply` — the same bridge the
//! launcher uses (src/lib/launcher/, src/lib/mcp/useMcpBridge.ts).

use crate::ai_settings::{AiSettings, AiState};
use serde::Serialize;
use std::collections::HashMap;
use std::io::Read;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError, Sender};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use tiny_http::{Header, Request, Response, Server};

const PATH: &str = "/mcp";
const PORT_ATTEMPTS: u16 = 10;
const MAX_BODY: u64 = 1024 * 1024;
const REPLY_TIMEOUT: Duration = Duration::from_secs(30);
const MAIN_WINDOW: &str = "main";
const TIMEOUT_BODY: &str = r#"{"jsonrpc":"2.0","id":null,"error":{"code":-32000,"message":"Annoto did not answer in time"}}"#;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Scope {
  Full,
  Feed,
}

impl Scope {
  fn as_str(self) -> &'static str {
    match self {
      Scope::Full => "full",
      Scope::Feed => "feed",
    }
  }
}

/// Constant-time comparison so a local attacker can't time the token byte by byte.
fn same(a: &str, b: &str) -> bool {
  a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// What the token may do and, for a Home account's own token, which account is writing.
pub fn scope_for(auth: Option<&str>, s: &AiSettings) -> Option<(Scope, Option<String>)> {
  let token = auth?.strip_prefix("Bearer ")?.trim();
  if token.is_empty() {
    None
  } else if same(token, &s.full_token) {
    Some((Scope::Full, None))
  } else if same(token, &s.feed_token) {
    Some((Scope::Feed, None))
  } else {
    s.accounts.iter().find(|a| same(token, &a.token)).map(|a| (Scope::Feed, Some(a.id.clone())))
  }
}

/// Blocks DNS rebinding: the Host must be our loopback address, and a browser page
/// (which always sends Origin) may only be one served from that same address.
pub fn host_allowed(host: Option<&str>, origin: Option<&str>, port: u16) -> bool {
  let hosts = [format!("127.0.0.1:{port}"), format!("localhost:{port}")];
  let host_ok = host.is_some_and(|h| hosts.iter().any(|x| x == h));
  // map_or, not is_none_or: rust-version is 1.77.
  let origin_ok = origin.map_or(true, |o| hosts.iter().any(|x| o == format!("http://{x}")));
  host_ok && origin_ok
}

#[derive(Debug, PartialEq, Eq)]
pub enum Reply {
  Body(String),
  Accepted,
  TimedOut,
}

pub fn await_reply(rx: Receiver<Option<String>>, timeout: Duration) -> Reply {
  match rx.recv_timeout(timeout) {
    Ok(Some(body)) => Reply::Body(body),
    Ok(None) => Reply::Accepted,
    Err(RecvTimeoutError::Timeout | RecvTimeoutError::Disconnected) => Reply::TimedOut,
  }
}

/// Requests waiting for the webview's answer, by id.
#[derive(Default)]
pub struct McpBridge {
  next: AtomicU64,
  pending: Mutex<HashMap<u64, Sender<Option<String>>>>,
  /// Set once the webview listens for `mcp://request` (`mcp_ready`); before that an
  /// emitted request would be lost and the client would wait for the full timeout.
  ready: AtomicBool,
}

impl McpBridge {
  pub fn is_ready(&self) -> bool {
    self.ready.load(Ordering::SeqCst)
  }

  pub fn mark_ready(&self) {
    self.ready.store(true, Ordering::SeqCst);
  }
}

#[tauri::command]
pub fn mcp_ready(bridge: tauri::State<'_, McpBridge>) {
  bridge.mark_ready();
}

#[derive(Serialize, Clone)]
struct McpRequest<'a> {
  id: u64,
  scope: &'a str,
  account: Option<String>,
  body: String,
}

#[tauri::command]
pub fn mcp_reply(bridge: tauri::State<'_, McpBridge>, id: u64, body: Option<String>) {
  if let Some(tx) = bridge.pending.lock().unwrap_or_else(|e| e.into_inner()).remove(&id) {
    let _ = tx.send(body);
  }
}

fn header<'r>(req: &'r Request, name: &'static str) -> Option<&'r str> {
  req.headers().iter().find(|h| h.field.equiv(name)).map(|h| h.value.as_str())
}

fn json(status: u16, body: &str) -> Response<std::io::Cursor<Vec<u8>>> {
  let content_type = Header::from_bytes("Content-Type", "application/json").expect("static header");
  Response::from_string(body).with_status_code(status).with_header(content_type)
}

fn empty(status: u16) -> Response<std::io::Cursor<Vec<u8>>> {
  Response::from_string("").with_status_code(status)
}

fn forward(app: &AppHandle, scope: Scope, account: Option<String>, body: String) -> Response<std::io::Cursor<Vec<u8>>> {
  let bridge = app.state::<McpBridge>();
  if app.get_webview_window(MAIN_WINDOW).is_none() || !bridge.is_ready() {
    return empty(503).with_header(Header::from_bytes("Retry-After", "2").expect("static header"));
  }
  let id = bridge.next.fetch_add(1, Ordering::SeqCst);
  let (tx, rx) = channel();
  bridge.pending.lock().unwrap_or_else(|e| e.into_inner()).insert(id, tx);
  if app.emit_to(MAIN_WINDOW, "mcp://request", McpRequest { id, scope: scope.as_str(), account, body }).is_err() {
    bridge.pending.lock().unwrap_or_else(|e| e.into_inner()).remove(&id);
    return empty(503);
  }
  let reply = await_reply(rx, REPLY_TIMEOUT);
  bridge.pending.lock().unwrap_or_else(|e| e.into_inner()).remove(&id);
  match reply {
    Reply::Body(b) => json(200, &b),
    Reply::Accepted => empty(202),
    Reply::TimedOut => json(504, TIMEOUT_BODY),
  }
}

fn handle(app: &AppHandle, mut req: Request, port: u16) {
  let path = req.url().split('?').next().unwrap_or("").to_string();
  let response = if path != PATH {
    empty(404)
  } else if *req.method() != tiny_http::Method::Post {
    empty(405).with_header(Header::from_bytes("Allow", "POST").expect("static header"))
  } else if !host_allowed(header(&req, "Host"), header(&req, "Origin"), port) {
    empty(403)
  } else {
    let settings = app.state::<AiState>().snapshot();
    match scope_for(header(&req, "Authorization"), &settings) {
      None => empty(401).with_header(Header::from_bytes("WWW-Authenticate", "Bearer").expect("static header")),
      Some((scope, account)) => {
        let mut body = String::new();
        match req.as_reader().take(MAX_BODY + 1).read_to_string(&mut body) {
          Err(_) => empty(400),
          Ok(n) if n as u64 > MAX_BODY => empty(413),
          Ok(_) => forward(app, scope, account, body),
        }
      }
    }
  };
  if let Err(e) = req.respond(response) {
    log::warn!("mcp: could not send response: {e}");
  }
}

/// Bind the configured port (or one of the next nine) on loopback and serve requests,
/// one thread each. Records the bound port in `AiState`.
pub fn start(app: &AppHandle) {
  let state = app.state::<AiState>();
  let first = state.snapshot().port;
  let bound = (0..PORT_ATTEMPTS)
    .filter_map(|i| first.checked_add(i))
    .find_map(|port| Server::http(("127.0.0.1", port)).ok().map(|server| (port, server)));
  let Some((port, server)) = bound else {
    log::error!("mcp: no free port in {first}..{}", first.saturating_add(PORT_ATTEMPTS - 1));
    return;
  };
  state.bound_port.store(port, Ordering::SeqCst);
  log::info!("mcp: listening on http://127.0.0.1:{port}{PATH}");
  let app = app.clone();
  std::thread::spawn(move || {
    for req in server.incoming_requests() {
      let app = app.clone();
      std::thread::spawn(move || handle(&app, req, port));
    }
  });
}

#[cfg(test)]
mod tests {
  use super::*;
  use crate::ai_accounts::{Account, Provider};
  use crate::ai_settings::AiSettings;
  use std::sync::mpsc::channel;

  fn settings() -> AiSettings {
    let accounts = vec![Account::new("a1".into(), Provider::Claude, None, "d".repeat(64))];
    AiSettings { port: 47821, full_token: "f".repeat(64), feed_token: "e".repeat(64), refresh_command: String::new(), interval_min: 15, accounts }
  }

  #[test]
  fn scope_for_maps_tokens() {
    let s = settings();
    assert_eq!(scope_for(Some(&format!("Bearer {}", "f".repeat(64))), &s), Some((Scope::Full, None)));
    assert_eq!(scope_for(Some(&format!("Bearer {}", "e".repeat(64))), &s), Some((Scope::Feed, None)));
    assert_eq!(scope_for(Some(&format!("Bearer {}", "d".repeat(64))), &s), Some((Scope::Feed, Some("a1".into()))));
    assert_eq!(scope_for(Some("Bearer nope"), &s), None);
    assert_eq!(scope_for(Some(&format!("Basic {}", "f".repeat(64))), &s), None);
    assert_eq!(scope_for(Some("Bearer "), &s), None);
    assert_eq!(scope_for(None, &s), None);
  }

  #[test]
  fn host_allowed_blocks_rebinding() {
    assert!(host_allowed(Some("127.0.0.1:47821"), None, 47821));
    assert!(host_allowed(Some("localhost:47821"), None, 47821));
    assert!(host_allowed(Some("localhost:47821"), Some("http://localhost:47821"), 47821));
    assert!(!host_allowed(Some("evil.com"), None, 47821));
    assert!(!host_allowed(Some("evil.com:47821"), None, 47821));
    assert!(!host_allowed(Some("127.0.0.1:47822"), None, 47821));
    assert!(!host_allowed(None, None, 47821));
    assert!(!host_allowed(Some("127.0.0.1:47821"), Some("https://evil.com"), 47821));
    assert!(!host_allowed(Some("127.0.0.1:47821"), Some("null"), 47821));
  }

  #[test]
  fn bridge_is_not_ready_until_the_webview_says_so() {
    let bridge = McpBridge::default();
    assert!(!bridge.is_ready());
    bridge.mark_ready();
    assert!(bridge.is_ready());
  }

  #[test]
  fn await_reply_times_out() {
    let (_tx, rx) = channel::<Option<String>>();
    let started = std::time::Instant::now();
    assert_eq!(await_reply(rx, Duration::from_millis(50)), Reply::TimedOut);
    assert!(started.elapsed() < Duration::from_secs(1));
  }

  #[test]
  fn await_reply_maps_body_and_notification() {
    let (tx, rx) = channel();
    tx.send(Some("{}".to_string())).unwrap();
    assert_eq!(await_reply(rx, Duration::from_millis(50)), Reply::Body("{}".to_string()));
    let (tx, rx) = channel();
    tx.send(None).unwrap();
    assert_eq!(await_reply(rx, Duration::from_millis(50)), Reply::Accepted);
  }
}
