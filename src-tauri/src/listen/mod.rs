//! Meeting recording (spec 2026-10-19 meeting recording, revised 2026-10-20, §3): starts the
//! recorder — Annoto itself with `--listen` (`recorder.rs`) — passes every line it prints to the
//! window as a `listen` event, and stops it. The audio stays in the app's data folder until the
//! window reads it into the note. The speech model is downloaded at launch (`model.rs`).

use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use base64::Engine;
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager, State};

mod ask;
mod audio;
mod capture;
mod dictate;
mod echo;
#[cfg(test)]
mod eval;
mod kept;
mod leftovers;
pub mod meaning;
mod model;
pub mod recorder;
pub mod permission;
mod promises;
pub mod summary;
mod polish;
#[cfg(target_os = "macos")]
mod tap;
mod tidy;
mod transcribe;

/// Same limit as an audio block (`MAX_ATTACHMENT_BYTES` in src/lib/media/media.ts).
const MAX_AUDIO_BYTES: u64 = 25 * 1024 * 1024;

/// The recorder: Annoto itself with `--listen` (`ANNOTO_LISTEN_BIN` replaces it in tests).
fn recorder_command() -> Result<(PathBuf, Vec<String>), String> {
  if let Some(bin) = std::env::var_os("ANNOTO_LISTEN_BIN") {
    return Ok((PathBuf::from(bin), Vec::new()));
  }
  let exe = std::env::current_exe().map_err(|e| format!("Could not find Annoto to record: {e}"))?;
  Ok((exe, vec!["--listen".into()]))
}

/// A running recorder. Its lines go to `on_line`; when it exits, `{"type":"exited","code":…}` follows.
pub struct Session {
  stdin: Option<ChildStdin>,
  child: Arc<Mutex<Child>>,
}

impl Session {
  pub fn spawn(bin: &Path, args: &[String], on_line: impl Fn(Value) + Send + 'static) -> Result<Session, String> {
    let mut child = Command::new(bin)
      .args(args)
      .stdin(Stdio::piped())
      .stdout(Stdio::piped())
      .stderr(Stdio::null())
      .spawn()
      .map_err(|e| format!("Could not start the recorder: {e}"))?;
    let stdout = child.stdout.take().ok_or("The recorder has no output")?;
    let stdin = child.stdin.take();
    let child: Arc<Mutex<Child>> = Arc::new(Mutex::new(child));
    let reaped = child.clone();
    std::thread::spawn(move || {
      for line in BufReader::new(stdout).lines().map_while(Result::ok) {
        let line = line.trim();
        if line.is_empty() {
          continue;
        }
        on_line(serde_json::from_str(line).unwrap_or_else(|_| json!({ "type": "warning", "message": line })));
      }
      let code = reaped.lock().ok().and_then(|mut c| c.wait().ok()).and_then(|s| s.code());
      on_line(json!({ "type": "exited", "code": code }));
    });
    Ok(Session { stdin, child })
  }

  /// Ends the recorder at once, keeping nothing (a cancelled dictation).
  pub fn kill(&mut self) {
    self.stdin = None;
    if let Ok(mut child) = self.child.lock() {
      let _ = child.kill();
    }
  }

  /// Asks the recorder to finish: it writes the audio, says `stopped`, and exits.
  pub fn stop(&mut self) -> Result<(), String> {
    if let Some(mut stdin) = self.stdin.take() {
      stdin.write_all(b"stop\n").map_err(|e| format!("Could not stop the recorder: {e}"))?;
    }
    Ok(())
  }
}

/// Lines that tell what happened: not the meters' ten a second, nor every partial line.
fn worth_logging(line: &Value) -> bool {
  match line["type"].as_str() {
    Some("level") => false,
    Some("text") => line["final"] == true,
    _ => true,
  }
}

/// A recorder line for the log: what happened, never what was said.
fn log_summary(line: &Value) -> String {
  let mut line = line.clone();
  if let Some(fields) = line.as_object_mut() {
    if let Some(text) = fields.get("text").and_then(Value::as_str) {
      let chars = text.chars().count();
      fields.insert("text".into(), json!(format!("<{chars} chars>")));
    }
  }
  line.to_string()
}

/// The base64 of a recording, which must be inside `root`. Its folder is removed once read — also
/// when it is too long to attach, so no meeting audio stays behind out of the person's sight.
pub fn read_recording(root: &Path, path: &Path) -> Result<String, String> {
  read_recording_within(root, path, MAX_AUDIO_BYTES)
}

fn read_recording_within(root: &Path, path: &Path, max_bytes: u64) -> Result<String, String> {
  let not_one = || "Not a recording".to_string();
  let root = root.canonicalize().map_err(|_| not_one())?;
  let file = path.canonicalize().map_err(|_| not_one())?;
  if !file.starts_with(&root) || file == root {
    return Err(not_one());
  }
  let size = std::fs::metadata(&file).map_err(|e| e.to_string())?.len();
  let read = if size > max_bytes { Err("Too long".to_string()) } else { std::fs::read(&file).map_err(|e| e.to_string()) };
  if let Some(dir) = file.parent().filter(|d| *d != root) {
    let _ = std::fs::remove_dir_all(dir);
  }
  read.map(|bytes| base64::engine::general_purpose::STANDARD.encode(bytes))
}

/// Removes what earlier runs left in the recordings folder (a crash or a quit mid-recording leaves
/// the raw per-source files); the folder itself stays.
fn clean_recordings(root: &Path) {
  for entry in std::fs::read_dir(root).into_iter().flatten().flatten() {
    let path = entry.path();
    let _ = if path.is_dir() { std::fs::remove_dir_all(&path) } else { std::fs::remove_file(&path) };
  }
}

fn recordings_dir(app: &AppHandle) -> Result<PathBuf, String> {
  let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("recordings");
  std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
  Ok(dir)
}

/// One recording at a time.
#[derive(Default)]
pub struct ListenState(Mutex<Option<Session>>);

impl ListenState {
  /// A recording is running: quitting now would cut it short (an update waits, src/updates.rs).
  pub fn is_recording(&self) -> bool {
    self.0.lock().map(|s| s.is_some()).unwrap_or(true)
  }
}

/// A check of the devices from Settings (Allow, Test): at most one, never beside a recording.
#[derive(Default)]
pub struct CheckState(Mutex<Option<Session>>);

/// A check would open the devices the recording is using.
pub fn may_check(recording: bool) -> Result<(), String> {
  if recording {
    Err("Recording now".into())
  } else {
    Ok(())
  }
}

/// Manages the recorder's state and starts the model download (spec §3: at launch, in the background).
pub fn setup(app: &AppHandle) {
  app.manage(ListenState::default());
  app.manage(CheckState::default());
  app.manage(model::ModelState::default());
  app.manage(SummaryLock::default());
  app.manage(DictationState::default());
  if let Ok(models) = app.path().app_data_dir().map(|d| d.join("models")) {
    // Off the main thread: it asks `ps` about each engine noted.
    std::thread::spawn(move || leftovers::setup(&models));
  }
  model::start_download(app);
  model::resume_meaning(app);
}

/// The microphone permission as a new process reads it. The app's own process keeps the answer
/// it read first: after an Allow it goes on saying "undetermined" until a relaunch, while the
/// recorder (started anew each time) is allowed. So ask a fresh recorder, the one that records.
#[cfg(target_os = "macos")]
fn mic_now() -> &'static str {
  let fresh = recorder_command().ok().and_then(|(bin, mut args)| {
    args.push("--mic-status".into());
    Command::new(bin).args(args).stdin(Stdio::null()).stderr(Stdio::null()).output().ok()
  });
  fresh
    .filter(|out| out.status.success())
    .and_then(|out| permission::status_word(&String::from_utf8_lossy(&out.stdout)))
    .unwrap_or_else(permission::mic)
}

#[cfg(not(target_os = "macos"))]
fn mic_now() -> &'static str {
  permission::mic()
}

#[tauri::command]
pub fn listen_check(app: AppHandle) -> Value {
  json!({
    "supported": true,
    "model": model::status(&app, model::Pack::Speech).to_json(),
    "summaryModel": model::summary_json(&app),
    "permissions": { "mic": mic_now(), "call": permission::call() }
  })
}

/// One summary request at a time: each starts the engine, and two would share the machine.
#[derive(Default)]
pub struct SummaryLock(tauri::async_runtime::Mutex<()>);

/// Notes and key moments of one part of a recording (spec §3), on this computer.
#[tauri::command]
pub async fn listen_summary_part(app: AppHandle, lock: State<'_, SummaryLock>, transcript: String) -> Result<Value, String> {
  let _one = lock.0.lock().await;
  // Its own engine: the kept ones let the memory go first.
  tidy::cool();
  meaning::cool();
  let result = summary::part(&model::summary_engine_dir(&app)?, &transcript).await;
  log::info!("listen: summary part {}", result.as_ref().map(|_| "ok".to_string()).unwrap_or_else(|e| format!("failed: {e}")));
  result
}

/// The summary and key moments of a recording, from its parts.
#[tauri::command]
pub async fn listen_summary_whole(app: AppHandle, lock: State<'_, SummaryLock>, parts: Vec<Value>) -> Result<Value, String> {
  let _one = lock.0.lock().await;
  // Its own engine: the kept ones let the memory go first.
  tidy::cool();
  meaning::cool();
  let result = summary::whole(&model::summary_engine_dir(&app)?, &parts).await;
  log::info!("listen: summary {}", result.as_ref().map(|_| "ok".to_string()).unwrap_or_else(|e| format!("failed: {e}")));
  result
}

/// **Ask again** on Settings › Meeting recording: macOS forgets the microphone answer for Annoto.
#[tauri::command]
pub fn listen_reset_mic(app: AppHandle) -> Result<(), String> {
  permission::reset_mic(&app.config().identifier)
}

/// **Try again** on the Record control after a failed download.
#[tauri::command]
pub fn listen_model_retry(app: AppHandle) {
  model::start_download(&app);
}

#[tauri::command]
pub fn listen_start(app: AppHandle, state: State<'_, ListenState>) -> Result<(), String> {
  let mut running = state.0.lock().map_err(|_| "The recorder is busy")?;
  if running.is_some() {
    return Err("Already recording".into());
  }
  // Record wins over a check from Settings: it stops, and gives the devices back.
  if let Some(mut check) = app.state::<CheckState>().0.lock().map_err(|_| "The recorder is busy")?.take() {
    let _ = check.stop();
  }
  let (bin, mut args) = recorder_command()?;
  let stamp = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
  let dir = recordings_dir(&app)?.join(stamp.to_string());
  args.extend(["--out".into(), dir.to_string_lossy().into_owned(), "--model".into(), model::model_dir(&app)?.to_string_lossy().into_owned()]);
  let relay = app.clone();
  log::info!("listen: start");
  let session = Session::spawn(&bin, &args, move |line| {
    if worth_logging(&line) {
      log::info!("listen: {}", log_summary(&line));
    }
    if line["type"] == "exited" {
      if let Ok(mut running) = relay.state::<ListenState>().0.lock() {
        *running = None;
      }
    }
    let _ = relay.emit("listen", line);
  })?;
  *running = Some(session);
  Ok(())
}

/// Opens `sources` ("mic", "call" or "both") for `seconds` (1–10) without recording; its lines go to
/// the window as `listen-check` events, never as `listen` ones (the recording's).
#[tauri::command]
pub fn listen_check_audio(app: AppHandle, state: State<'_, ListenState>, checks: State<'_, CheckState>, sources: String, seconds: u64) -> Result<(), String> {
  may_check(state.0.lock().map_err(|_| "The recorder is busy")?.is_some())?;
  if !matches!(sources.as_str(), "mic" | "call" | "both") {
    return Err(format!("Unknown sources: {sources}"));
  }
  let mut running = checks.0.lock().map_err(|_| "The recorder is busy")?;
  if running.is_some() {
    return Err("A check is running".into());
  }
  let (bin, mut args) = recorder_command()?;
  args.extend(["--check".into(), seconds.clamp(1, 10).to_string(), "--sources".into(), sources]);
  let relay = app.clone();
  let session = Session::spawn(&bin, &args, move |line| {
    if line["type"] == "exited" {
      if let Ok(mut running) = relay.state::<CheckState>().0.lock() {
        *running = None;
      }
    }
    let _ = relay.emit("listen-check", line);
  })?;
  *running = Some(session);
  Ok(())
}

/// Whether a recording is running — after a reload the window takes it back instead of losing sight
/// of it. With none running, what earlier runs left behind is removed.
#[tauri::command]
pub fn listen_status(app: AppHandle, state: State<'_, ListenState>) -> Result<Value, String> {
  let running = state.0.lock().map_err(|_| "The recorder is busy")?.is_some();
  if !running {
    clean_recordings(&recordings_dir(&app)?);
  }
  Ok(json!({ "running": running }))
}

#[tauri::command]
pub fn listen_stop(state: State<'_, ListenState>) -> Result<(), String> {
  match state.0.lock().map_err(|_| "The recorder is busy")?.as_mut() {
    Some(session) => session.stop(),
    None => Ok(()),
  }
}

#[tauri::command]
pub async fn listen_audio(app: AppHandle, path: String) -> Result<String, String> {
  let root = recordings_dir(&app)?;
  tauri::async_runtime::spawn_blocking(move || read_recording(&root, Path::new(&path))).await.map_err(|e| e.to_string())?
}

/// One dictation at a time. Its number tags its lines, so the last lines of one cancelled or
/// replaced are told apart from the next one's.
#[derive(Default)]
pub struct DictationState {
  running: Mutex<Option<(u64, Session)>>,
  last: AtomicU64,
}

impl DictationState {
  pub fn is_running(&self) -> bool {
    self.running.lock().map(|r| r.is_some()).unwrap_or(true)
  }
}

/// Why dictation can't start now, or None when it can.
fn dictation_refused(recording: bool, model_ready: bool, mic: &str) -> Option<&'static str> {
  if recording {
    return Some("Annoto is recording a meeting: dictation is off until it stops.");
  }
  if !model_ready {
    return Some("Dictation needs the speech model, which isn't ready yet. See Settings › Meeting recording.");
  }
  matches!(mic, "denied" | "restricted").then_some("Annoto isn't allowed to use the microphone. Allow it in Settings › Meeting recording.")
}

/// Starts dictating into the window's `dictation` events; returns the number its lines carry as `session`.
#[tauri::command]
pub fn dictation_start(app: AppHandle, state: State<'_, DictationState>, listen: State<'_, ListenState>) -> Result<u64, String> {
  let recording = listen.0.lock().map_err(|_| "The recorder is busy")?.is_some();
  let model = model::model_dir(&app)?;
  if let Some(why) = dictation_refused(recording, model::is_ready(&model), mic_now()) {
    return Err(why.into());
  }
  let mut running = state.running.lock().map_err(|_| "Dictation is busy")?;
  // The window asks for a new one only after it let the last one go.
  if let Some((_, mut old)) = running.take() {
    old.kill();
  }
  let id = state.last.fetch_add(1, Ordering::SeqCst) + 1;
  // The writing pass's engine loads while the person speaks.
  if let Ok(dir) = model::dictation_engine_dir(&app) {
    tauri::async_runtime::spawn_blocking(move || tidy::warm(&dir));
  }
  let (bin, mut args) = recorder_command()?;
  args.extend(["--dictate".into(), "--model".into(), model.to_string_lossy().into_owned()]);
  let relay = app.clone();
  log::info!("dictation: start {id}");
  let session = Session::spawn(&bin, &args, move |mut line| {
    if worth_logging(&line) {
      log::info!("dictation: {}", log_summary(&line));
    }
    if line["type"] == "exited" {
      if let Ok(mut running) = relay.state::<DictationState>().running.lock() {
        if running.as_ref().is_some_and(|(n, _)| *n == id) {
          *running = None;
        }
      }
    }
    line["session"] = json!(id);
    let _ = relay.emit("dictation", line);
  })?;
  *running = Some((id, session));
  Ok(id)
}

/// Stops listening: what was said is decoded, then `stopped` follows.
#[tauri::command]
pub fn dictation_stop(state: State<'_, DictationState>) -> Result<(), String> {
  match state.running.lock().map_err(|_| "Dictation is busy")?.as_mut() {
    Some((_, session)) => session.stop(),
    None => Ok(()),
  }
}

/// Esc: ends the dictation at once, keeping nothing.
#[tauri::command]
pub fn dictation_cancel(state: State<'_, DictationState>) -> Result<(), String> {
  if let Some((_, mut session)) = state.running.lock().map_err(|_| "Dictation is busy")?.take() {
    session.kill();
  }
  Ok(())
}

/// Dictated text cleaned up on this computer for where it goes (tidy.rs). A meeting summary holding
/// the engine is not waited for: the text comes back with only the sure fixes, and a note.
#[tauri::command]
pub async fn dictation_tidy(app: AppHandle, lock: State<'_, SummaryLock>, text: String, context: Option<tidy::TidyContext>) -> Result<tidy::Tidied, String> {
  let context = context.unwrap_or_default();
  let Ok(_one) = lock.0.try_lock() else {
    return Ok(tidy::tidy(Err("the summary engine is busy with a meeting summary".into()), &text, &context).await);
  };
  let engine = match model::dictation_engine_dir(&app) {
    Ok(dir) => tidy::engine(&dir).await,
    Err(e) => Err(e),
  };
  let tidied = tidy::tidy(engine, &text, &context).await;
  log::info!("dictation: tidy {}", tidied.note.as_deref().map_or("ok".to_string(), |n| format!("as heard: {n}")));
  Ok(tidied)
}

/// Command mode: the selection `text` edited as the spoken `instruction` says.
#[tauri::command]
pub async fn dictation_edit(app: AppHandle, lock: State<'_, SummaryLock>, text: String, instruction: String) -> Result<String, String> {
  let _one = lock.0.try_lock().map_err(|_| "The summary engine is busy with a meeting summary. Try again when it is done.".to_string())?;
  let engine = tidy::engine(&model::dictation_engine_dir(&app)?).await?;
  tidy::edit(&engine, &text, &instruction).await
}

/// Ask your notes (ask.rs): `question` answered from the `notes` the window found, by the summary
/// model this computer runs, kept loaded for a follow-up like dictation's.
#[tauri::command]
pub async fn notes_ask(app: AppHandle, lock: State<'_, SummaryLock>, question: String, notes: Vec<ask::Source>, today: String) -> Result<ask::Answer, String> {
  let _one = lock.0.try_lock().map_err(|_| "The writing model is busy with a meeting summary. Try again when it is done.".to_string())?;
  let engine = tidy::engine(&model::summary_engine_dir(&app)?).await?;
  ask::ask(&engine, &question, &notes, &today).await
}

/// Promises in a note (promises.rs), for the Home. Never waits on the engine: a summary or a dictation
/// holding it means "not now", and the window tries again another time.
#[tauri::command]
pub async fn notes_promises(app: AppHandle, lock: State<'_, SummaryLock>, text: String, context: promises::PromiseContext) -> Result<Vec<promises::Promise>, String> {
  let _one = lock.0.try_lock().map_err(|_| "The writing model is busy. Try again when it is done.".to_string())?;
  let engine = tidy::engine(&model::summary_engine_dir(&app)?).await?;
  promises::find(&engine, &text, &context).await
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn dictation_says_why_it_cannot_start() {
    assert!(dictation_refused(true, true, "granted").unwrap().contains("recording a meeting"));
    assert!(dictation_refused(false, false, "granted").unwrap().contains("speech model"));
    assert!(dictation_refused(false, true, "denied").unwrap().contains("microphone"));
    assert!(dictation_refused(false, true, "restricted").unwrap().contains("microphone"));
    // Undetermined: the system asks when the microphone opens.
    assert_eq!(dictation_refused(false, true, "undetermined"), None);
    assert_eq!(dictation_refused(false, true, "granted"), None);
  }

  #[test]
  fn a_killed_recorder_ends_at_once() {
    let dir = tempdir();
    let bin = script(&dir, "echo '{\"type\":\"started\",\"mic\":true,\"system\":false}'\nexec sleep 30");
    let (tx, rx) = std::sync::mpsc::channel();
    let mut s = Session::spawn(&bin, &[], move |v| tx.send(v).unwrap()).unwrap();
    assert_eq!(rx.recv_timeout(std::time::Duration::from_secs(5)).unwrap()["type"], "started");
    let started = std::time::Instant::now();
    s.kill();
    assert_eq!(rx.recv_timeout(std::time::Duration::from_secs(5)).unwrap()["type"], "exited");
    assert!(started.elapsed() < std::time::Duration::from_secs(5));
  }

  #[test]
  fn a_check_is_refused_while_recording() {
    assert_eq!(may_check(true), Err("Recording now".to_string()));
    assert_eq!(may_check(false), Ok(()));
  }

  fn tempdir() -> PathBuf {
    let dir = std::env::temp_dir().join(format!("annoto-listen-{}-{}", std::process::id(), SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()));
    std::fs::create_dir_all(&dir).unwrap();
    dir
  }

  fn script(dir: &Path, body: &str) -> PathBuf {
    use std::os::unix::fs::PermissionsExt;
    let path = dir.join("helper.sh");
    std::fs::write(&path, format!("#!/bin/sh\n{body}\n")).unwrap();
    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
    path
  }

  #[test]
  fn relays_json_lines_turns_other_lines_into_warnings_and_reports_the_exit() {
    let dir = tempdir();
    let bin = script(&dir, "echo '{\"type\":\"started\",\"mic\":true,\"system\":false}'\necho oops\nread line\necho '{\"type\":\"stopped\",\"audio\":null,\"seconds\":1}'");
    let (tx, rx) = std::sync::mpsc::channel();
    let mut s = Session::spawn(&bin, &[], move |v| tx.send(v).unwrap()).unwrap();
    s.stop().unwrap();
    let got: Vec<String> = (0..4)
      .map_while(|_| rx.recv_timeout(std::time::Duration::from_secs(5)).ok())
      .map(|v| v["type"].as_str().unwrap_or_default().to_string())
      .collect();
    assert_eq!(got, ["started", "warning", "stopped", "exited"]);
  }

  #[test]
  fn the_recorder_is_this_program() {
    if std::env::var_os("ANNOTO_LISTEN_BIN").is_some() {
      return;
    }
    let (bin, args) = recorder_command().unwrap();
    assert_eq!(bin, std::env::current_exe().unwrap());
    assert_eq!(args, ["--listen"]);
  }

  #[test]
  fn the_log_keeps_what_happened_not_every_level_or_partial() {
    assert!(worth_logging(&json!({ "type": "started", "mic": true })));
    assert!(worth_logging(&json!({ "type": "text", "final": true, "text": "x" })));
    assert!(!worth_logging(&json!({ "type": "text", "final": false, "text": "x" })));
    assert!(!worth_logging(&json!({ "type": "level", "mic": 0.4, "system": 0.1 })));
  }

  #[test]
  fn the_log_never_holds_what_was_said() {
    let line = json!({ "type": "text", "source": "mic", "final": true, "text": "secret plans", "at": 1 });
    let logged = log_summary(&line);
    assert!(!logged.contains("secret"), "{logged}");
    assert!(logged.contains("<12 chars>"), "{logged}");
  }

  #[test]
  fn a_path_outside_the_recordings_folder_is_refused() {
    let root = tempdir();
    assert_eq!(read_recording(&root, &PathBuf::from("/etc/hosts")).unwrap_err(), "Not a recording");
  }

  #[test]
  fn a_recording_is_read_as_base64_and_its_folder_removed() {
    let root = tempdir();
    let one = root.join("1700");
    std::fs::create_dir_all(&one).unwrap();
    std::fs::write(one.join("meeting.m4a"), b"abc").unwrap();
    assert_eq!(read_recording(&root, &one.join("meeting.m4a")).unwrap(), "YWJj");
    assert!(!one.exists());
  }

  #[test]
  fn a_recording_over_the_limit_is_refused_and_its_folder_removed() {
    let root = tempdir();
    let one = root.join("1701");
    std::fs::create_dir_all(&one).unwrap();
    std::fs::write(one.join("meeting.m4a"), b"abc").unwrap();
    assert_eq!(read_recording_within(&root, &one.join("meeting.m4a"), 2).unwrap_err(), "Too long");
    assert!(!one.exists());
  }

  #[test]
  fn what_an_earlier_run_left_is_removed_and_the_folder_kept() {
    let root = tempdir();
    for name in ["1", "2"] {
      std::fs::create_dir_all(root.join(name)).unwrap();
      std::fs::write(root.join(name).join("mic.caf"), b"x").unwrap();
    }
    clean_recordings(&root);
    assert!(root.exists());
    assert_eq!(std::fs::read_dir(&root).unwrap().count(), 0);
  }
}
