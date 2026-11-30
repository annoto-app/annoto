//! Optional refresh command (spec 2026-10-18 §6.7): run while the window is shown, at
//! most every N minutes, plus on demand. The command line is written by the user in
//! the Connect AI panel; it gets the feed-only token, so whatever it reads (Slack,
//! email — attacker-reachable text) cannot make it read notes through Annoto.

use crate::ai_settings::{write_private, AiState};
use crate::mcp::McpBridge;
use serde::Serialize;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager};

const RUN_TIMEOUT: Duration = Duration::from_secs(5 * 60);
const READY_POLL: Duration = Duration::from_millis(500);
const TICK: Duration = Duration::from_secs(15);
const POLL: Duration = Duration::from_millis(100);
const STDERR_TAIL: usize = 2000;
/// After the command ends, how long to wait for the rest of its stderr.
const STDERR_GRACE: Duration = Duration::from_secs(2);
const CONFIG_FILE: &str = "refresh-mcp.json";
/// Empty, private working folder for the run, so file access can't wander into `/` or the home folder.
const WORK_DIR: &str = "refresh-workdir";

#[derive(Debug, PartialEq, Eq)]
pub enum RunOutcome {
  Ok,
  Failed { code: Option<i32>, stderr_tail: String },
  TimedOut,
  Skipped,
}

/// Clears the running flag however the run ends.
struct RunningGuard<'a>(&'a AtomicBool);

impl Drop for RunningGuard<'_> {
  fn drop(&mut self) {
    self.0.store(false, Ordering::SeqCst);
  }
}

fn tail(bytes: &[u8]) -> String {
  let text = String::from_utf8_lossy(bytes);
  let mut start = text.len().saturating_sub(STDERR_TAIL);
  while !text.is_char_boundary(start) {
    start += 1;
  }
  text[start..].trim().to_string()
}

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// The user's login shell, so a GUI-launched app finds CLIs (e.g. `claude`) on their PATH.
/// Each run gets its own process group (Unix) so a timeout can stop everything it started.
fn shell_command(cmd: &str) -> Command {
  #[cfg(windows)]
  {
    use std::os::windows::process::CommandExt;
    let mut c = Command::new("cmd");
    // raw_arg: cmd.exe parses its own quoting; Rust's escaping would split the preset's
    // quoted prompt and tool list. CREATE_NO_WINDOW: no console flash on each run.
    c.raw_arg("/D /S /C").raw_arg(format!("\"{cmd}\"")).creation_flags(CREATE_NO_WINDOW);
    c
  }
  #[cfg(not(windows))]
  {
    use std::os::unix::process::CommandExt;
    let shell = std::env::var("SHELL").ok().filter(|s| !s.is_empty()).unwrap_or_else(|| "/bin/sh".to_string());
    let mut c = Command::new(shell);
    c.args(["-lc", cmd]).process_group(0);
    c
  }
}

/// Stop the run and everything it spawned (the shell alone would leave `claude` running).
fn kill_tree(child: &mut std::process::Child) {
  #[cfg(unix)]
  {
    // SAFETY: killpg only sends a signal; the id is our own child's process group
    // (process_group(0) made the child its group leader).
    unsafe {
      libc::killpg(child.id() as libc::pid_t, libc::SIGKILL);
    }
  }
  #[cfg(windows)]
  {
    use std::os::windows::process::CommandExt;
    let _ = Command::new("taskkill")
      .args(["/T", "/F", "/PID", &child.id().to_string()])
      .creation_flags(CREATE_NO_WINDOW)
      .stdout(Stdio::null())
      .stderr(Stdio::null())
      .status();
  }
  let _ = child.kill();
}

const LOOKUP_TIMEOUT: Duration = Duration::from_secs(5);

/// The first line of a shell lookup that is an absolute path to an existing file
/// (interactive shells may print banners or escape codes first).
fn first_existing_path(stdout: &[u8]) -> Option<String> {
  String::from_utf8_lossy(stdout)
    .lines()
    .map(str::trim)
    .find(|l| Path::new(l).is_absolute() && Path::new(l).is_file())
    .map(str::to_string)
}

/// `name` as an executable file in one of `dirs`.
fn find_in_dirs(name: &str, dirs: &[PathBuf]) -> Option<String> {
  dirs.iter().map(|d| d.join(name)).find(|p| is_executable(p)).map(|p| p.to_string_lossy().into_owned())
}

#[cfg(unix)]
fn is_executable(p: &Path) -> bool {
  use std::os::unix::fs::PermissionsExt;
  p.metadata().is_ok_and(|m| m.is_file() && m.permissions().mode() & 0o111 != 0)
}

#[cfg(not(unix))]
fn is_executable(p: &Path) -> bool {
  p.is_file()
}

/// Run a lookup command, giving up after `LOOKUP_TIMEOUT` (an interactive shell could hang).
fn lookup_output(mut command: Command) -> Option<Vec<u8>> {
  let mut child = command.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().ok()?;
  let mut stdout = child.stdout.take()?;
  let (tx, rx) = std::sync::mpsc::channel();
  std::thread::spawn(move || {
    let mut buf = Vec::new();
    let _ = stdout.read_to_end(&mut buf);
    let _ = tx.send(buf);
  });
  let out = rx.recv_timeout(LOOKUP_TIMEOUT).ok();
  kill_tree(&mut child);
  let _ = child.wait();
  out
}

/// Where `name` (e.g. `claude`) is installed. A Finder-launched app has a minimal PATH and a
/// login shell skips ~/.zshrc, so try: login shell, interactive login shell, then the usual
/// install folders.
pub fn locate(name: &str) -> Option<String> {
  if name.is_empty() || !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
    return None;
  }
  #[cfg(windows)]
  {
    let mut c = Command::new("where");
    c.arg(name);
    {
      use std::os::windows::process::CommandExt;
      c.creation_flags(CREATE_NO_WINDOW);
    }
    lookup_output(c).and_then(|out| first_existing_path(&out))
  }
  #[cfg(not(windows))]
  {
    let shell = std::env::var("SHELL").ok().filter(|s| !s.is_empty()).unwrap_or_else(|| "/bin/sh".to_string());
    let via = |flags: &str| {
      use std::os::unix::process::CommandExt;
      let mut c = Command::new(&shell);
      c.args([flags, &format!("command -v {name}")]).process_group(0);
      lookup_output(c).and_then(|out| first_existing_path(&out))
    };
    let home = std::env::var("HOME").map(PathBuf::from).unwrap_or_default();
    let dirs = [
      home.join(".local/bin"),
      home.join(".claude/local"),
      home.join(".npm-global/bin"),
      home.join(".bun/bin"),
      PathBuf::from("/opt/homebrew/bin"),
      PathBuf::from("/usr/local/bin"),
    ];
    via("-lc").or_else(|| via("-ilc")).or_else(|| find_in_dirs(name, &dirs))
  }
}

#[tauri::command]
pub fn ai_detect_claude() -> Option<String> {
  locate("claude")
}

/// Run `cmd` once unless a run is already in flight. Kills it after `timeout`.
pub fn run_once(cmd: &str, env: &[(&str, String)], cwd: Option<&Path>, timeout: Duration, running: &AtomicBool) -> RunOutcome {
  if running.swap(true, Ordering::SeqCst) {
    return RunOutcome::Skipped;
  }
  let _guard = RunningGuard(running);
  let mut command = shell_command(cmd);
  command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped());
  for (k, v) in env {
    command.env(k, v);
  }
  if let Some(dir) = cwd {
    command.current_dir(dir);
  }
  let mut child = match command.spawn() {
    Ok(c) => c,
    Err(e) => return RunOutcome::Failed { code: None, stderr_tail: e.to_string() },
  };
  // Drain stderr on its own thread so a chatty command can't fill the pipe and stall.
  let mut stderr = child.stderr.take();
  let (stderr_tx, stderr_rx) = std::sync::mpsc::channel();
  std::thread::spawn(move || {
    let mut buf = Vec::new();
    if let Some(s) = stderr.as_mut() {
      let _ = s.read_to_end(&mut buf);
    }
    let _ = stderr_tx.send(buf);
  });
  let started = Instant::now();
  let status = loop {
    match child.try_wait() {
      Ok(Some(status)) => break Some(status),
      Ok(None) if started.elapsed() >= timeout => {
        kill_tree(&mut child);
        let _ = child.wait();
        break None;
      }
      Ok(None) => std::thread::sleep(POLL),
      Err(e) => return RunOutcome::Failed { code: None, stderr_tail: e.to_string() },
    }
  };
  // Bounded: a grandchild that escaped the kill could otherwise hold stderr open forever.
  let err = tail(&stderr_rx.recv_timeout(STDERR_GRACE).unwrap_or_default());
  match status {
    None => RunOutcome::TimedOut,
    Some(s) if s.success() => RunOutcome::Ok,
    Some(s) => RunOutcome::Failed { code: s.code(), stderr_tail: err },
  }
}

/// MCP client config handed to the command via `$ANNOTO_MCP_CONFIG` (Claude Code's `--mcp-config`).
pub fn mcp_config_json(endpoint: &str, feed_token: &str) -> String {
  serde_json::json!({
    "mcpServers": { "annoto_feed": { "type": "http", "url": endpoint, "headers": { "Authorization": format!("Bearer {feed_token}") } } }
  })
  .to_string()
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RefreshEvent {
  state: &'static str,
  at_ms: u64,
  error: Option<String>,
}

#[derive(Default)]
pub struct RefreshState {
  running: AtomicBool,
  last: Mutex<Option<RefreshEvent>>,
  /// When the last run started (scheduled or ↻), by the wall clock.
  last_started: Mutex<Option<SystemTime>>,
}

/// Whether a run is due: never ran, or the last one is `interval` old by the wall clock.
/// `Instant` stops while the machine sleeps, which would delay the morning refresh by the
/// time left before the lid closed; a clock that moved backwards counts as due.
pub fn is_due(last: Option<SystemTime>, now: SystemTime, interval: Duration) -> bool {
  last.map_or(true, |t| now.duration_since(t).map_or(true, |elapsed| elapsed >= interval))
}

/// Whether the scheduler should start a run: a command is set, the window is shown and
/// the last run is old. A run reads three sources for minutes on the person's AI quota,
/// so nothing runs for a list nobody is looking at; coming back to an old list starts one
/// on the next tick.
pub fn should_schedule(command: &str, window_shown: bool, last: Option<SystemTime>, now: SystemTime, interval: Duration) -> bool {
  !command.trim().is_empty() && window_shown && is_due(last, now, interval)
}

/// The main window is on screen (not closed to the background, not minimized).
fn main_window_shown(app: &AppHandle) -> bool {
  app
    .get_webview_window("main")
    .map_or(false, |w| w.is_visible().unwrap_or(false) && !w.is_minimized().unwrap_or(false))
}

fn private_dir(dir: &Path) -> std::io::Result<()> {
  std::fs::create_dir_all(dir)?;
  #[cfg(unix)]
  {
    use std::os::unix::fs::PermissionsExt;
    std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700))?;
  }
  Ok(())
}

fn now_ms() -> u64 {
  SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn report(app: &AppHandle, state: &'static str, error: Option<String>) {
  let event = RefreshEvent { state, at_ms: now_ms(), error };
  *app.state::<RefreshState>().last.lock().unwrap_or_else(|e| e.into_inner()) = Some(event.clone());
  let _ = app.emit_to("main", "ai://refresh", event);
}

fn run(app: &AppHandle) {
  let ai = app.state::<AiState>();
  let settings = ai.snapshot();
  let cmd = settings.refresh_command.trim().to_string();
  if cmd.is_empty() {
    return;
  }
  let refresh = app.state::<RefreshState>();
  if refresh.running.load(Ordering::SeqCst) {
    return;
  }
  let Some(endpoint) = ai.endpoint() else {
    report(app, "error", Some("Annoto's MCP endpoint is not running.".into()));
    return;
  };
  let config = ai.dir.join(CONFIG_FILE);
  if let Err(e) = write_private(&config, &mcp_config_json(&endpoint, &settings.feed_token)) {
    report(app, "error", Some(format!("Could not write {CONFIG_FILE}: {e}")));
    return;
  }
  let work_dir = ai.dir.join(WORK_DIR);
  if let Err(e) = private_dir(&work_dir) {
    report(app, "error", Some(format!("Could not create {WORK_DIR}: {e}")));
    return;
  }
  *refresh.last_started.lock().unwrap_or_else(|e| e.into_inner()) = Some(SystemTime::now());
  report(app, "running", None);
  let env = [
    ("ANNOTO_MCP_URL", endpoint),
    ("ANNOTO_FEED_TOKEN", settings.feed_token),
    ("ANNOTO_MCP_CONFIG", config.to_string_lossy().into_owned()),
  ];
  match run_once(&cmd, &env, Some(&work_dir), RUN_TIMEOUT, &refresh.running) {
    RunOutcome::Ok => report(app, "ok", None),
    RunOutcome::Failed { code, stderr_tail } => {
      let code = code.map_or("signal".to_string(), |c| c.to_string());
      report(app, "error", Some(format!("Exited with {code}\n{stderr_tail}").trim().to_string()));
    }
    RunOutcome::TimedOut => report(app, "error", Some("Timed out after 5 min".into())),
    RunOutcome::Skipped => {}
  }
}

/// Once the webview answers MCP requests, run whenever `should_schedule` says so.
pub fn start(app: &AppHandle) {
  let app = app.clone();
  std::thread::spawn(move || {
    while !app.state::<McpBridge>().is_ready() {
      std::thread::sleep(READY_POLL);
    }
    loop {
      let settings = app.state::<AiState>().snapshot();
      let interval = Duration::from_secs(u64::from(settings.interval_min) * 60);
      let last = *app.state::<RefreshState>().last_started.lock().unwrap_or_else(|e| e.into_inner());
      // No command yet: nothing ran, so a newly saved command runs on the next tick.
      if should_schedule(&settings.refresh_command, main_window_shown(&app), last, SystemTime::now(), interval) {
        run(&app);
      }
      std::thread::sleep(TICK);
    }
  });
}

#[tauri::command]
pub fn ai_refresh_now(app: AppHandle) -> Result<(), String> {
  if app.state::<AiState>().snapshot().refresh_command.trim().is_empty() {
    return Err("No refresh command set".into());
  }
  std::thread::spawn(move || run(&app));
  Ok(())
}

#[tauri::command]
pub fn ai_refresh_status(state: tauri::State<'_, RefreshState>) -> Option<RefreshEvent> {
  state.last.lock().unwrap_or_else(|e| e.into_inner()).clone()
}

#[cfg(all(test, unix))]
mod tests {
  use super::*;

  fn run(cmd: &str, env: &[(&str, String)], timeout: Duration) -> RunOutcome {
    run_once(cmd, env, None, timeout, &AtomicBool::new(false))
  }

  #[test]
  fn run_once_ok() {
    assert_eq!(run("exit 0", &[], Duration::from_secs(5)), RunOutcome::Ok);
  }

  #[test]
  fn run_once_reports_exit_code_and_stderr_tail() {
    match run("echo boom >&2; exit 3", &[], Duration::from_secs(5)) {
      RunOutcome::Failed { code, stderr_tail } => {
        assert_eq!(code, Some(3));
        assert!(stderr_tail.contains("boom"));
      }
      other => panic!("expected Failed, got {other:?}"),
    }
  }

  #[test]
  fn stderr_tail_keeps_the_end() {
    match run("i=0; while [ $i -lt 600 ]; do echo line$i >&2; i=$((i+1)); done; exit 1", &[], Duration::from_secs(5)) {
      RunOutcome::Failed { stderr_tail, .. } => {
        assert!(stderr_tail.len() <= STDERR_TAIL);
        assert!(stderr_tail.contains("line599"));
        assert!(!stderr_tail.contains("line0\n"));
      }
      other => panic!("expected Failed, got {other:?}"),
    }
  }

  #[test]
  fn run_once_times_out_and_kills() {
    let started = std::time::Instant::now();
    assert_eq!(run("sleep 5", &[], Duration::from_millis(300)), RunOutcome::TimedOut);
    assert!(started.elapsed() < Duration::from_secs(2));
  }

  #[test]
  fn timeout_kills_the_whole_command_not_just_the_shell() {
    // A compound command keeps the shell as parent: killing only the shell would leave
    // `sleep` running, holding stderr open and the run stuck.
    let dir = std::env::temp_dir().join(format!("annoto-refresh-kill-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let marker = dir.join("still-running");
    let _ = std::fs::remove_file(&marker);
    let cmd = format!("sleep 2; touch '{}'", marker.display());
    let started = std::time::Instant::now();
    assert_eq!(run(&cmd, &[], Duration::from_millis(200)), RunOutcome::TimedOut);
    assert!(started.elapsed() < Duration::from_secs(1), "returned after {:?}", started.elapsed());
    std::thread::sleep(Duration::from_millis(2500));
    assert!(!marker.exists(), "the command kept running after the timeout");
  }

  #[test]
  fn due_by_wall_clock_so_sleep_counts() {
    let now = SystemTime::now();
    let interval = Duration::from_secs(15 * 60);
    assert!(is_due(None, now, interval), "never ran");
    assert!(!is_due(Some(now - Duration::from_secs(10 * 60)), now, interval));
    // Last run at 17:55, lid closed overnight: due the moment the machine wakes.
    assert!(is_due(Some(now - Duration::from_secs(15 * 3600)), now, interval));
    // Clock moved backwards: run rather than wait for an unknown time.
    assert!(is_due(Some(now + Duration::from_secs(60)), now, interval));
  }

  #[test]
  fn second_run_is_skipped_while_running() {
    let running = AtomicBool::new(true);
    assert_eq!(run_once("exit 0", &[], None, Duration::from_secs(1), &running), RunOutcome::Skipped);
    assert!(running.load(Ordering::SeqCst));
  }

  #[test]
  fn running_flag_is_released_after_a_run() {
    let running = AtomicBool::new(false);
    run_once("exit 0", &[], None, Duration::from_secs(5), &running);
    assert!(!running.load(Ordering::SeqCst));
  }

  #[test]
  fn env_reaches_the_command() {
    let env = [("ANNOTO_FEED_TOKEN", "abc".to_string())];
    assert_eq!(run("test \"$ANNOTO_FEED_TOKEN\" = abc", &env, Duration::from_secs(5)), RunOutcome::Ok);
  }

  #[test]
  fn runs_in_the_given_directory() {
    let dir = std::env::temp_dir().join(format!("annoto-refresh-cwd-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let real = dir.canonicalize().unwrap();
    let cmd = format!("test \"$(pwd -P)\" = \"{}\"", real.display());
    assert_eq!(run_once(&cmd, &[], Some(&dir), Duration::from_secs(5), &AtomicBool::new(false)), RunOutcome::Ok);
  }

  #[test]
  fn lookup_output_keeps_only_an_existing_absolute_path() {
    // Interactive shells can print banners or escape codes before `command -v`'s answer.
    assert_eq!(first_existing_path(b"\x1b[0mWelcome!\n/bin/sh\n"), Some("/bin/sh".to_string()));
    assert_eq!(first_existing_path(b"claude: aliased to npx claude\n"), None);
    assert_eq!(first_existing_path(b"/no/such/claude\n"), None);
  }

  #[test]
  fn find_in_dirs_returns_executables_only() {
    use std::os::unix::fs::PermissionsExt;
    let dir = std::env::temp_dir().join(format!("annoto-locate-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let tool = dir.join("annoto-fake-cli");
    std::fs::write(&tool, "#!/bin/sh\n").unwrap();
    std::fs::set_permissions(&tool, std::fs::Permissions::from_mode(0o644)).unwrap();
    assert_eq!(find_in_dirs("annoto-fake-cli", &[dir.clone()]), None);
    std::fs::set_permissions(&tool, std::fs::Permissions::from_mode(0o755)).unwrap();
    assert_eq!(find_in_dirs("annoto-fake-cli", &[dir.clone()]), Some(tool.to_string_lossy().into_owned()));
  }

  #[test]
  fn locate_finds_installed_commands_only() {
    assert!(locate("sh").is_some_and(|p| p.ends_with("/sh")));
    assert_eq!(locate("annoto-no-such-command-xyz"), None);
  }

  #[test]
  fn refresh_config_carries_the_feed_token_only() {
    let json = mcp_config_json("http://127.0.0.1:47821/mcp", "feedtok");
    let v: serde_json::Value = serde_json::from_str(&json).unwrap();
    // Own name, so it never merges with a user-registered full-token `annoto` server.
    assert!(v["mcpServers"].get("annoto").is_none());
    assert_eq!(v["mcpServers"]["annoto_feed"]["url"], "http://127.0.0.1:47821/mcp");
    assert_eq!(v["mcpServers"]["annoto_feed"]["type"], "http");
    assert_eq!(v["mcpServers"]["annoto_feed"]["headers"]["Authorization"], "Bearer feedtok");
  }

  #[test]
  fn scheduled_runs_only_while_the_window_is_shown() {
    let now = SystemTime::now();
    let hour = Duration::from_secs(3600);
    let old = Some(now - 2 * hour);
    assert!(should_schedule("claude -p x", true, old, now, hour));
    assert!(!should_schedule("claude -p x", false, old, now, hour), "hidden window: nobody is looking");
    assert!(!should_schedule("claude -p x", true, Some(now - hour / 2), now, hour), "not due yet");
    assert!(!should_schedule("  ", true, None, now, hour), "no command");
  }
}
