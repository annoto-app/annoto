//! Calendars (spec 2026-10-19 LifeOS piece 2 §4.1, §5): the person's ICS links and how
//! Annoto fetches them. The links are passwords, so Rust owns them in a private
//! `<app config dir>/calendars.json`; the webview only ever sees id, name, colour,
//! host and address, and asks Rust to fetch a calendar by id.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use crate::ai_settings::{new_token, write_private};

const FILE: &str = "calendars.json";
/// A calendar's ICS is refused past this size (spec §5).
pub const MAX_BYTES: usize = 20 * 1024 * 1024;
const TIMEOUT: Duration = Duration::from_secs(30);
const MAX_REDIRECTS: usize = 10;
const TOO_BIG: &str = "The calendar is too big (over 20 MB)";

/// One calendar as stored on disk: the link is a secret.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CalendarSource {
  pub id: String,
  pub name: String,
  pub color: String,
  pub url: String,
  /// The person's address on this calendar, to hide meetings they declined.
  pub address: Option<String>,
}

/// What the webview sees of a calendar: everything but the link.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CalendarView {
  pub id: String,
  pub name: String,
  pub color: String,
  pub host: String,
  pub address: Option<String>,
}

/// An https link, with `webcal://` read as `https://`; anything else is refused.
pub fn normalize_url(raw: &str) -> Result<String, String> {
  let trimmed = raw.trim();
  let https = match trimmed.strip_prefix("webcal://") {
    Some(rest) => format!("https://{rest}"),
    None => trimmed.to_string(),
  };
  let url = reqwest::Url::parse(&https).map_err(|_| "That is not a calendar link".to_string())?;
  if url.scheme() != "https" || !url.host_str().is_some_and(|h| !h.is_empty()) {
    return Err("Use the calendar's https or webcal link".into());
  }
  Ok(url.to_string())
}

pub fn view(src: &CalendarSource) -> CalendarView {
  let host = reqwest::Url::parse(&src.url).ok().and_then(|u| u.host_str().map(str::to_string)).unwrap_or_default();
  CalendarView { id: src.id.clone(), name: src.name.clone(), color: src.color.clone(), host, address: src.address.clone() }
}

pub fn load_list(dir: &Path) -> Vec<CalendarSource> {
  std::fs::read_to_string(dir.join(FILE)).ok().and_then(|raw| serde_json::from_str(&raw).ok()).unwrap_or_default()
}

pub fn save_list(dir: &Path, list: &[CalendarSource]) -> std::io::Result<()> {
  std::fs::create_dir_all(dir)?;
  let json = serde_json::to_string_pretty(list).map_err(std::io::Error::other)?;
  write_private(&dir.join(FILE), &json)
}

/// The person-facing reason a fetch failed. Never the error's own text: it holds the link.
fn describe(e: &reqwest::Error) -> String {
  if e.is_redirect() {
    "The link redirected away from https".into()
  } else if e.is_timeout() {
    "No connection (timed out)".into()
  } else {
    "No connection".into()
  }
}

/// GET `url` and return its body as text, refusing errors, redirects away from https and
/// bodies over `max_bytes`. The caller passes a link already checked by `normalize_url`.
pub async fn fetch_text(url: &str, max_bytes: usize, timeout: Duration) -> Result<String, String> {
  let client = reqwest::Client::builder()
    .timeout(timeout)
    .redirect(reqwest::redirect::Policy::custom(|attempt| {
      if attempt.url().scheme() != "https" {
        attempt.error("redirect away from https")
      } else if attempt.previous().len() >= MAX_REDIRECTS {
        attempt.stop()
      } else {
        attempt.follow()
      }
    }))
    .build()
    .map_err(|e| describe(&e))?;
  let mut res = client.get(url).send().await.map_err(|e| describe(&e))?;
  let status = res.status();
  if !status.is_success() {
    return Err(format!("The link returned {} — copy the secret address again", status.as_u16()));
  }
  if res.content_length().is_some_and(|n| n > max_bytes as u64) {
    return Err(TOO_BIG.into());
  }
  let mut body = Vec::new();
  while let Some(chunk) = res.chunk().await.map_err(|e| describe(&e))? {
    if body.len() + chunk.len() > max_bytes {
      return Err(TOO_BIG.into());
    }
    body.extend_from_slice(&chunk);
  }
  Ok(String::from_utf8_lossy(&body).into_owned())
}

fn clean(value: Option<String>) -> Option<String> {
  value.map(|v| v.trim().to_string()).filter(|v| !v.is_empty())
}

/// The calendars, held by Rust and saved on every change.
pub struct CalendarsState {
  dir: PathBuf,
  list: Mutex<Vec<CalendarSource>>,
}

impl CalendarsState {
  pub fn new(dir: PathBuf) -> Self {
    let list = load_list(&dir);
    Self { dir, list: Mutex::new(list) }
  }

  fn snapshot(&self) -> Vec<CalendarSource> {
    self.list.lock().map(|l| l.clone()).unwrap_or_default()
  }

  /// Apply `change` to a copy, save it, then keep it: a failed save changes nothing.
  fn update<T>(&self, change: impl FnOnce(&mut Vec<CalendarSource>) -> Result<T, String>) -> Result<T, String> {
    let mut list = self.list.lock().map_err(|_| "Calendars are busy".to_string())?;
    let mut next = list.clone();
    let out = change(&mut next)?;
    save_list(&self.dir, &next).map_err(|e| format!("Couldn't save calendars: {e}"))?;
    *list = next;
    Ok(out)
  }
}

#[tauri::command]
pub fn calendars_list(state: tauri::State<'_, CalendarsState>) -> Vec<CalendarView> {
  state.snapshot().iter().map(view).collect()
}

/// Fetch a link before it is saved, so the panel can show its name and event count.
#[tauri::command]
pub async fn calendar_probe(url: String) -> Result<String, String> {
  let url = normalize_url(&url)?;
  fetch_text(&url, MAX_BYTES, TIMEOUT).await
}

#[tauri::command]
pub fn calendar_add(
  state: tauri::State<'_, CalendarsState>,
  url: String,
  name: String,
  color: String,
  address: Option<String>,
) -> Result<CalendarView, String> {
  let src = CalendarSource {
    id: new_token()[..16].to_string(),
    name: clean(Some(name)).unwrap_or_else(|| "Calendar".into()),
    color,
    url: normalize_url(&url)?,
    address: clean(address),
  };
  state.update(|list| {
    list.push(src.clone());
    Ok(view(&src))
  })
}

#[tauri::command]
pub fn calendar_update(
  state: tauri::State<'_, CalendarsState>,
  id: String,
  name: String,
  color: String,
  address: Option<String>,
  url: Option<String>,
) -> Result<CalendarView, String> {
  let url = url.map(|u| normalize_url(&u)).transpose()?;
  state.update(|list| {
    let src = list.iter_mut().find(|s| s.id == id).ok_or("No such calendar")?;
    src.name = clean(Some(name)).unwrap_or_else(|| src.name.clone());
    src.color = color;
    src.address = clean(address);
    if let Some(url) = url {
      src.url = url;
    }
    Ok(view(src))
  })
}

#[tauri::command]
pub fn calendar_remove(state: tauri::State<'_, CalendarsState>, id: String) -> Result<(), String> {
  state.update(|list| {
    list.retain(|s| s.id != id);
    Ok(())
  })
}

#[tauri::command]
pub async fn calendar_fetch(state: tauri::State<'_, CalendarsState>, id: String) -> Result<String, String> {
  let url = state.snapshot().into_iter().find(|s| s.id == id).map(|s| s.url).ok_or("No such calendar")?;
  fetch_text(&url, MAX_BYTES, TIMEOUT).await
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::path::PathBuf;
  use std::time::Duration;

  fn temp_dir(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("annoto-cal-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
  }

  fn source() -> CalendarSource {
    CalendarSource {
      id: "c1".into(),
      name: "Work".into(),
      color: "blue".into(),
      url: "https://calendar.google.com/calendar/ical/x/private-abc/basic.ics".into(),
      address: Some("me@example.com".into()),
    }
  }

  /// Serve one response on 127.0.0.1 and return its URL.
  fn serve(status: u16, body: Vec<u8>) -> String {
    let server = tiny_http::Server::http("127.0.0.1:0").unwrap();
    let port = server.server_addr().to_ip().unwrap().port();
    std::thread::spawn(move || {
      if let Ok(req) = server.recv() {
        let _ = req.respond(tiny_http::Response::from_data(body).with_status_code(status));
      }
    });
    format!("http://127.0.0.1:{port}/cal.ics")
  }

  #[test]
  fn normalize_url_accepts_https_and_reads_webcal_as_https() {
    assert_eq!(normalize_url("webcal://p01-calendars.icloud.com/x.ics").unwrap(), "https://p01-calendars.icloud.com/x.ics");
    assert_eq!(normalize_url(" https://calendar.google.com/a/basic.ics ").unwrap(), "https://calendar.google.com/a/basic.ics");
    for bad in ["http://x", "file:///etc/passwd", "ftp://x", "", "https://"] {
      assert!(normalize_url(bad).is_err(), "{bad} must be refused");
    }
  }

  #[test]
  fn the_list_round_trips_in_a_private_file() {
    let dir = temp_dir("list");
    save_list(&dir, &[source()]).unwrap();
    assert_eq!(load_list(&dir), vec![source()]);
    #[cfg(unix)]
    {
      use std::os::unix::fs::PermissionsExt;
      let mode = std::fs::metadata(dir.join("calendars.json")).unwrap().permissions().mode();
      assert_eq!(mode & 0o777, 0o600);
    }
  }

  #[test]
  fn a_view_shows_the_host_and_never_the_link() {
    let v = view(&source());
    assert_eq!(v.host, "calendar.google.com");
    let json = serde_json::to_string(&v).unwrap();
    assert!(!json.contains("private-abc"), "{json}");
    assert!(json.contains("\"address\":\"me@example.com\""));
  }

  #[test]
  fn fetch_text_returns_the_body() {
    let url = serve(200, b"BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n".to_vec());
    let text = tauri::async_runtime::block_on(fetch_text(&url, 1 << 20, Duration::from_secs(5))).unwrap();
    assert!(text.starts_with("BEGIN:VCALENDAR"));
  }

  #[test]
  fn fetch_text_reports_the_status_of_a_broken_link() {
    let url = serve(404, b"nope".to_vec());
    let err = tauri::async_runtime::block_on(fetch_text(&url, 1 << 20, Duration::from_secs(5))).unwrap_err();
    assert!(err.contains("404"), "{err}");
  }

  #[test]
  fn fetch_text_refuses_a_calendar_over_the_limit() {
    let url = serve(200, vec![b'x'; 21 * 1024 * 1024]);
    let err = tauri::async_runtime::block_on(fetch_text(&url, MAX_BYTES, Duration::from_secs(10))).unwrap_err();
    assert!(err.contains("too big"), "{err}");
  }
}
