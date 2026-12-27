//! Refreshing the Home (spec 2026-10-18 §6.7): each account (ai_accounts.rs) reads its connectors in turn, while the
//! window is shown, at most every N minutes, plus on demand. A run gets the account's own feed-only token, so whatever
//! it reads (chat, email: attacker-reachable text) cannot make it read notes through Annoto.

use crate::ai_accounts::{profile_env, run_args, Account, Provider};
use crate::ai_settings::{write_private, AiState};
use crate::ai_tools::{find_cli, look_again, program, work_dir};
use crate::mcp::McpBridge;
use serde::Serialize;
use std::collections::HashMap;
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
/// How long to wait for a reading told to stop: it may still be asking its tool who is signed in.
const STOP_LIMIT: Duration = Duration::from_secs(60);
const QUIT_LIMIT: Duration = Duration::from_secs(2);
/// Empty, private working folder for the run, so file access can't wander into `/` or the home folder.
pub const WORK_DIR: &str = "refresh-workdir";

#[derive(Debug, PartialEq, Eq)]
pub enum RunOutcome {
  Ok,
  Failed { code: Option<i32>, stderr_tail: String },
  TimedOut,
  Stopped,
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
pub const CREATE_NO_WINDOW: u32 = 0x0800_0000;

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
pub fn kill_tree(child: &mut std::process::Child) {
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
/// (interactive shells may print banners or escape codes first). On Windows npm puts a shell script
/// with no extension next to the `.cmd` that starts.
fn first_existing_path(stdout: &[u8]) -> Option<String> {
  String::from_utf8_lossy(stdout)
    .lines()
    .map(str::trim)
    .find(|l| Path::new(l).is_absolute() && Path::new(l).is_file() && (cfg!(unix) || Path::new(l).extension().is_some()))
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

/// Run `command` once. Kills it after `timeout`, or as soon as `stop` is set.
pub fn run_once(mut command: Command, env: &[(&str, String)], cwd: Option<&Path>, timeout: Duration, stop: &AtomicBool) -> RunOutcome {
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
      Ok(None) if started.elapsed() >= timeout || stop.load(Ordering::SeqCst) => {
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
    None if stop.load(Ordering::SeqCst) => RunOutcome::Stopped,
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
  account: String,
  state: &'static str,
  at_ms: u64,
  error: Option<String>,
}

#[derive(Default)]
pub struct RefreshState {
  /// One run at a time: accounts share the feed, and a person's quota.
  turn: Mutex<()>,
  /// The account being read, and whether that reading must stop.
  reading: Mutex<Option<String>>,
  stop: AtomicBool,
  /// Annoto is quitting: nothing begins any more.
  closing: AtomicBool,
  /// How each account's last run stands.
  last: Mutex<HashMap<String, RefreshEvent>>,
  /// When the last run started (scheduled or ↻), by the wall clock.
  last_started: Mutex<Option<SystemTime>>,
}

impl RefreshState {
  fn begin(&self, account: &str) {
    let mut reading = self.reading.lock().unwrap_or_else(|e| e.into_inner());
    *reading = Some(account.into());
    self.stop.store(self.closing.load(Ordering::SeqCst), Ordering::SeqCst);
  }

  /// The reading is over; true when it was asked to stop.
  fn end(&self) -> bool {
    let mut reading = self.reading.lock().unwrap_or_else(|e| e.into_inner());
    *reading = None;
    self.stop.load(Ordering::SeqCst)
  }

  /// Stops the reading of `account` if it is under way: what it may read has changed.
  pub fn stop(&self, account: &str) {
    let reading = self.reading.lock().unwrap_or_else(|e| e.into_inner());
    if reading.as_deref() == Some(account) {
      self.stop.store(true, Ordering::SeqCst);
    }
  }

  fn wait_while(&self, limit: Duration, busy: impl Fn(Option<&str>) -> bool) {
    let until = Instant::now() + limit;
    while Instant::now() < until && busy(self.reading.lock().unwrap_or_else(|e| e.into_inner()).as_deref()) {
      std::thread::sleep(POLL);
    }
  }

  pub fn stop_and_wait(&self, account: &str) {
    self.stop(account);
    self.wait_while(STOP_LIMIT, |reading| reading == Some(account));
  }

  /// Quitting: a tool left behind would go on reading with nobody to stop it.
  pub fn close(&self) {
    self.closing.store(true, Ordering::SeqCst);
    self.stop.store(true, Ordering::SeqCst);
    self.wait_while(QUIT_LIMIT, |reading| reading.is_some());
  }
}

/// Whether a run is due: never ran, or the last one is `interval` old by the wall clock.
/// `Instant` stops while the machine sleeps, which would delay the morning refresh by the
/// time left before the lid closed; a clock that moved backwards counts as due.
pub fn is_due(last: Option<SystemTime>, now: SystemTime, interval: Duration) -> bool {
  last.map_or(true, |t| now.duration_since(t).map_or(true, |elapsed| elapsed >= interval))
}

/// Whether the scheduler should start a run: an account has something to read, the window is shown and
/// the last run is old. A run reads three sources for minutes on the person's AI quota,
/// so nothing runs for a list nobody is looking at; coming back to an old list starts one
/// on the next tick.
pub fn should_schedule(has_accounts: bool, window_shown: bool, last: Option<SystemTime>, now: SystemTime, interval: Duration) -> bool {
  has_accounts && window_shown && is_due(last, now, interval)
}

/// The main window is on screen (not closed to the background, not minimized).
fn main_window_shown(app: &AppHandle) -> bool {
  app
    .get_webview_window("main")
    .map_or(false, |w| w.is_visible().unwrap_or(false) && !w.is_minimized().unwrap_or(false))
}

pub fn private_dir(dir: &Path) -> std::io::Result<()> {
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

fn report(app: &AppHandle, account: &str, state: &'static str, error: Option<String>) {
  let event = RefreshEvent { account: account.into(), state, at_ms: now_ms(), error };
  app.state::<RefreshState>().last.lock().unwrap_or_else(|e| e.into_inner()).insert(account.into(), event.clone());
  let _ = app.emit_to("main", "ai://refresh", event);
}

/// One account's run: see who is signed in and what is connected now (it may have changed outside Annoto; a few
/// seconds, and no model is asked), then let its tool fill the Home.
fn run_account(app: &AppHandle, account: &Account) -> Result<(), String> {
  let ai = app.state::<AiState>();
  let endpoint = ai.endpoint().ok_or("Annoto's MCP endpoint is not running.")?;
  let by_command = account.provider == Provider::Command;
  let account = if by_command { account.clone() } else { look_again(&ai, &account.id)? };
  if !by_command && !account.can_read() {
    return Err("None of its sources can be reached: sign in again, or check that they are still connected".into());
  }
  let cwd = work_dir(&ai)?;
  let config = ai.dir.join(format!("refresh-mcp-{}.json", account.id));
  write_private(&config, &mcp_config_json(&endpoint, &account.token)).map_err(|e| format!("Could not write the run's settings: {e}"))?;
  let command = if by_command {
    shell_command(&account.command)
  } else {
    let mut command = program(&find_cli(account.provider)?, &profile_env(&account, &ai.dir));
    command.args(run_args(&account, &endpoint, &config));
    command
  };
  // Claude Code has it all in the file, and would pass these on to the other servers it starts.
  let env = match account.provider {
    Provider::Claude => vec![],
    _ => vec![("ANNOTO_MCP_URL", endpoint), ("ANNOTO_FEED_TOKEN", account.token.clone()), ("ANNOTO_MCP_CONFIG", config.to_string_lossy().into_owned())],
  };
  let outcome = run_once(command, &env, Some(&cwd), RUN_TIMEOUT, &app.state::<RefreshState>().stop);
  let _ = std::fs::remove_file(&config); // it holds the token
  match outcome {
    RunOutcome::Ok | RunOutcome::Stopped => Ok(()),
    RunOutcome::Failed { code, stderr_tail } => Err(format!("Exited with {}\n{stderr_tail}", code.map_or("signal".to_string(), |c| c.to_string())).trim().to_string()),
    RunOutcome::TimedOut => Err("Timed out after 5 min".into()),
  }
}

/// Reads one account as it is now. Told to stop, it begins again with what is left to read: a connector was turned off,
/// or the account is gone.
fn read_account(app: &AppHandle, id: &str) {
  let refresh = app.state::<RefreshState>();
  while !refresh.closing.load(Ordering::SeqCst) {
    // First begin, then see whether it is still there: a removal in between is seen one way or the other.
    refresh.begin(id);
    let Some(account) = app.state::<AiState>().snapshot().accounts.into_iter().find(|a| a.id == id) else {
      refresh.end();
      refresh.last.lock().unwrap_or_else(|e| e.into_inner()).remove(id);
      return;
    };
    report(app, id, "running", None);
    let result = if account.is_ready() { run_account(app, &account) } else { Ok(()) };
    if refresh.end() {
      continue;
    }
    match result {
      Ok(()) => report(app, id, "ok", None),
      Err(e) => report(app, id, "error", Some(e)),
    }
    return;
  }
}

/// Every account in turn, or only `only`. Call with the turn held.
fn run(app: &AppHandle, only: Option<&str>) {
  if only.is_none() {
    *app.state::<RefreshState>().last_started.lock().unwrap_or_else(|e| e.into_inner()) = Some(SystemTime::now());
  }
  let accounts = app.state::<AiState>().snapshot().accounts;
  for account in accounts.iter().filter(|a| only.map_or(a.is_ready(), |id| id == a.id)) {
    read_account(app, &account.id);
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
      let refresh = app.state::<RefreshState>();
      let last = *refresh.last_started.lock().unwrap_or_else(|e| e.into_inner());
      if should_schedule(settings.accounts.iter().any(Account::is_ready), main_window_shown(&app), last, SystemTime::now(), interval) {
        let _turn = refresh.turn.lock().unwrap_or_else(|e| e.into_inner());
        run(&app, None);
      }
      std::thread::sleep(TICK);
    }
  });
}

/// Read now: every account, or one (just added). Waits for a run under way to end.
#[tauri::command]
pub fn ai_refresh_now(app: AppHandle, account: Option<String>) -> Result<(), String> {
  if app.state::<AiState>().snapshot().accounts.is_empty() {
    return Err("No account to ask yet".into());
  }
  std::thread::spawn(move || {
    let refresh = app.state::<RefreshState>();
    let _turn = refresh.turn.lock().unwrap_or_else(|e| e.into_inner());
    run(&app, account.as_deref());
  });
  Ok(())
}

#[tauri::command]
pub fn ai_refresh_status(state: tauri::State<'_, RefreshState>) -> Vec<RefreshEvent> {
  state.last.lock().unwrap_or_else(|e| e.into_inner()).values().cloned().collect()
}

#[cfg(all(test, unix))]
mod tests {
  use super::*;

  fn run(cmd: &str, env: &[(&str, String)], timeout: Duration) -> RunOutcome {
    run_once(shell_command(cmd), env, None, timeout, &AtomicBool::new(false))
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
  fn a_run_told_to_stop_ends_at_once() {
    let stop = AtomicBool::new(false);
    let started = Instant::now();
    std::thread::scope(|s| {
      s.spawn(|| {
        std::thread::sleep(Duration::from_millis(200));
        stop.store(true, Ordering::SeqCst);
      });
      assert_eq!(run_once(shell_command("sleep 5"), &[], None, Duration::from_secs(5), &stop), RunOutcome::Stopped);
    });
    assert!(started.elapsed() < Duration::from_secs(2));
  }

  #[test]
  fn only_the_account_being_read_is_stopped() {
    let state = RefreshState::default();
    state.begin("a1");
    state.stop("b2");
    assert!(!state.end());
    state.begin("a1");
    state.stop("a1");
    assert!(state.end());
    state.stop("a1");
    state.begin("a1");
    assert!(!state.end(), "a stop asked before a reading began is not for it");
    state.close();
    state.begin("a1");
    assert!(state.end(), "nothing begins while Annoto quits");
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
    assert_eq!(run_once(shell_command(&cmd), &[], Some(&dir), Duration::from_secs(5), &AtomicBool::new(false)), RunOutcome::Ok);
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
    assert!(should_schedule(true, true, old, now, hour));
    assert!(!should_schedule(true, false, old, now, hour), "hidden window: nobody is looking");
    assert!(!should_schedule(true, true, Some(now - hour / 2), now, hour), "not due yet");
    assert!(!should_schedule(false, true, None, now, hour), "no account to ask");
  }
}
