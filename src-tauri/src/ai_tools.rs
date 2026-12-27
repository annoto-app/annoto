//! The command-line tools behind the Home's accounts (ai_accounts.rs): finding them, signing in, reading which
//! connectors an account has, and the settings page's commands.

use crate::ai_accounts::{account_id, claude_account, claude_connectors, codex_look, profile_dir, profile_env, role_name, Account, AccountView, Look, Provider, CLAUDE_ALONE};
use crate::ai_settings::{new_token, AiState};
use crate::refresh::{kill_tree, locate, private_dir, RefreshState, WORK_DIR};
use serde::Serialize;
use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{channel, Receiver};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

const LOOK_TIMEOUT: Duration = Duration::from_secs(45);
const SIGN_IN_TIMEOUT: Duration = Duration::from_secs(10 * 60);
const SIGN_OUT_TIMEOUT: Duration = Duration::from_secs(15);
const POLL: Duration = Duration::from_millis(150);
/// Claude Code fetches the account's connectors while it starts, and on its own does not wait for them: it lists none,
/// and they read as disconnected. The wait ends as soon as all have answered; this is for one that never does.
const CONNECTORS_WAIT: [(&str, &str); 2] = [("MCP_CONNECTION_NONBLOCKING", "0"), ("MCP_CONNECT_TIMEOUT_MS", "20000")];
const ID_LENGTH: usize = 8;

/// What would make a tool read as someone other than who is signed in, or send what it reads elsewhere.
const NOT_THEIRS: &[&str] = &["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "CLAUDE_CODE_OAUTH_TOKEN", "OPENAI_API_KEY", "OPENAI_BASE_URL", "CODEX_API_KEY"];

/// A tool started directly, with no shell between: its arguments can hold anything. A Finder-launched app has a
/// minimal PATH, and some of these tools are scripts that look for their runtime on it.
/// ponytail: what a login shell exports (a proxy, say) is not seen; run through the shell if someone needs it.
pub fn program(bin: &str, env: &[(&'static str, String)]) -> Command {
  // On Windows these would be folders anyone on the computer can make.
  let home = std::env::var_os("HOME").filter(|h| cfg!(unix) && !h.is_empty()).map(|h| PathBuf::from(h).join(".local/bin"));
  let usual = home.into_iter().chain(["/opt/homebrew/bin", "/usr/local/bin"].into_iter().filter(|_| cfg!(unix)).map(PathBuf::from));
  let now = std::env::var_os("PATH").unwrap_or_default();
  let dirs = Path::new(bin).parent().map(Path::to_path_buf).into_iter().chain(usual).chain(std::env::split_paths(&now));
  let mut command = Command::new(bin);
  if let Ok(path) = std::env::join_paths(dirs) {
    command.env("PATH", path);
  }
  for name in NOT_THEIRS {
    command.env_remove(name);
  }
  // The person's instructions to Claude Code are for their own work, not for this.
  command.env("CLAUDE_CODE_DISABLE_CLAUDE_MDS", "1").envs(CONNECTORS_WAIT).envs(env.iter().map(|(k, v)| (*k, v)));
  #[cfg(unix)]
  {
    use std::os::unix::process::CommandExt;
    command.process_group(0);
  }
  #[cfg(windows)]
  {
    use std::os::windows::process::CommandExt;
    command.creation_flags(crate::refresh::CREATE_NO_WINDOW);
  }
  command
}

/// A started tool whose output is read line by line until a deadline; stopped, with all it started, when dropped.
struct Talk {
  child: Child,
  lines: Receiver<String>,
  until: Instant,
}

impl Talk {
  fn start(mut command: Command, timeout: Duration) -> Result<Self, String> {
    let mut child = command.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().map_err(|e| e.to_string())?;
    let stdout = child.stdout.take().ok_or("no output")?;
    let (tx, lines) = channel();
    std::thread::spawn(move || {
      for line in BufReader::new(stdout).lines().map_while(Result::ok) {
        if tx.send(line).is_err() {
          break;
        }
      }
    });
    Ok(Self { child, lines, until: Instant::now() + timeout })
  }

  /// The first line `pick` takes something from; None when the output or the time ends first.
  fn find<T>(&self, mut pick: impl FnMut(&str) -> Option<T>) -> Option<T> {
    loop {
      let line = self.lines.recv_timeout(self.until.saturating_duration_since(Instant::now())).ok()?;
      if let Some(found) = pick(&line) {
        return Some(found);
      }
    }
  }

  fn say(&mut self, message: &Value) -> Result<(), String> {
    let stdin = self.child.stdin.as_mut().ok_or("closed")?;
    writeln!(stdin, "{message}").and_then(|()| stdin.flush()).map_err(|e| e.to_string())
  }

  /// One JSON-RPC question to Codex's app server, and its answer.
  fn ask(&mut self, id: u32, method: &str, params: Value) -> Result<Value, String> {
    self.say(&json!({ "id": id, "method": method, "params": params }))?;
    let answer = self
      .find(|line| serde_json::from_str::<Value>(line).ok().filter(|m| m["id"] == id && m.get("method").is_none()))
      .ok_or_else(|| "Codex did not answer in time".to_string())?;
    if let Some(error) = answer["error"]["message"].as_str() {
      return Err(error.to_string());
    }
    Ok(answer["result"].clone())
  }
}

impl Drop for Talk {
  fn drop(&mut self) {
    kill_tree(&mut self.child);
    let _ = self.child.wait();
  }
}

/// Who the tool is signed in as with `env`, and what is connected to that account. Nothing is asked of a model: Claude
/// Code lists its tools before the first request, and is stopped there. Err: nobody is signed in, or it did not answer.
fn look(provider: Provider, bin: &str, env: &[(&'static str, String)], cwd: &Path) -> Result<Look, String> {
  match provider {
    Provider::Claude => {
      let (email, plan) = claude_who(bin, env)?;
      let mut command = program(bin, env);
      command.current_dir(cwd).args(["-p", "Say ok", "--output-format", "stream-json", "--verbose", "--model", "haiku", "--tools", "ToolSearch", "--permission-mode", "dontAsk"]).args(CLAUDE_ALONE);
      let mut talk = Talk::start(command, LOOK_TIMEOUT)?;
      drop(talk.child.stdin.take()); // it waits for piped input to end
      let (connectors, others) = talk.find(claude_connectors).ok_or("Claude Code did not list its connectors in time")?;
      Ok(Look { email, plan, connectors, others })
    }
    Provider::Chatgpt => {
      let mut command = program(bin, env);
      command.current_dir(cwd).arg("app-server");
      let mut talk = Talk::start(command, LOOK_TIMEOUT)?;
      talk.ask(1, "initialize", json!({ "clientInfo": { "name": "annoto", "title": "Annoto", "version": env!("CARGO_PKG_VERSION") } }))?;
      talk.say(&json!({ "method": "initialized" }))?;
      let account = talk.ask(2, "account/read", json!({}))?;
      if account["account"].is_null() {
        return Err(SIGNED_OUT.into());
      }
      let servers = talk.ask(3, "mcpServerStatus/list", json!({ "detail": "toolsAndAuthOnly" }))?;
      codex_look(&account, &servers).ok_or_else(|| SIGNED_OUT.to_string())
    }
    Provider::Command => Err("A command has no account to read".into()),
  }
}

/// The settings page offers to sign in where a message says "sign in again" (src/lib/ai/accounts.ts).
const SIGNED_OUT: &str = "Signed out: sign in again";

fn claude_who(bin: &str, env: &[(&'static str, String)]) -> Result<(Option<String>, Option<String>), String> {
  let mut command = program(bin, env);
  command.args(["auth", "status", "--json"]);
  let talk = Talk::start(command, LOOK_TIMEOUT)?;
  let mut all = String::new();
  talk.find(|line| {
    all.push_str(line);
    all.push('\n');
    None::<()>
  });
  claude_account(&all).ok_or_else(|| SIGNED_OUT.into())
}

/// Someone else than the account was added for: their messages must not go under its name.
fn someone_else(account: &Account, seen: &Look) -> Option<String> {
  let (was, now) = (account.email.as_deref()?, seen.email.as_deref()?);
  (!was.eq_ignore_ascii_case(now)).then(|| format!("{} is signed in as {now} now: sign in again as {was}, or remove this account and add the other", label(account.provider)))
}

/// Reads the account again and saves what it has.
pub fn look_again(ai: &AiState, id: &str) -> Result<Account, String> {
  let account = ai.snapshot().accounts.into_iter().find(|a| a.id == id).ok_or("This account is gone")?;
  let bin = find_cli(account.provider)?;
  let cwd = work_dir(ai)?;
  let seen = look(account.provider, &bin, &profile_env(&account, &ai.dir), &cwd)?;
  if let Some(problem) = someone_else(&account, &seen) {
    return Err(problem);
  }
  change(ai, id, |a| a.with_look(seen))
}

pub fn find_cli(provider: Provider) -> Result<String, String> {
  let name = provider.cli().ok_or("Not a tool Annoto knows")?;
  locate(name).ok_or_else(|| format!("{} is not on this computer", label(provider)))
}

fn label(provider: Provider) -> &'static str {
  match provider {
    Provider::Claude => "Claude Code",
    Provider::Chatgpt => "Codex",
    Provider::Command => "The command",
  }
}

pub fn work_dir(ai: &AiState) -> Result<PathBuf, String> {
  let dir = ai.dir.join(WORK_DIR);
  private_dir(&dir).map_err(|e| format!("Could not create {WORK_DIR}: {e}"))?;
  Ok(dir)
}

/// Replaces the account with what `f` makes of it, as it is now: it may have changed while a tool was answering.
fn change(ai: &AiState, id: &str, f: impl FnOnce(&Account) -> Account) -> Result<Account, String> {
  let mut changed = None;
  ai.update(|s| {
    if let Some(at) = s.accounts.iter().position(|a| a.id == id) {
      let next = f(&s.accounts[at]);
      s.accounts[at] = next.clone();
      changed = Some(next);
    }
  })?;
  changed.ok_or_else(|| "This account is gone".into())
}

/// The sign-in under way, so Cancel can stop it. One at a time: a tool answers the browser on its own port.
#[derive(Default)]
pub struct SignIn {
  busy: AtomicBool,
  cancelled: AtomicBool,
}

struct Busy<'a>(&'a AtomicBool);

impl SignIn {
  fn begin(&self) -> Result<Busy<'_>, String> {
    if self.busy.swap(true, Ordering::SeqCst) {
      return Err("Another sign-in is open in your browser".into());
    }
    self.cancelled.store(false, Ordering::SeqCst);
    Ok(Busy(&self.busy))
  }
}

impl Drop for Busy<'_> {
  fn drop(&mut self) {
    self.0.store(false, Ordering::SeqCst);
  }
}

/// The tool's own sign-in: it opens the browser, and ends once the person is done there.
fn sign_in(provider: Provider, bin: &str, env: &[(&'static str, String)], cancelled: &AtomicBool, timeout: Duration) -> Result<(), String> {
  let mut command = program(bin, env);
  match provider {
    Provider::Claude => command.args(["auth", "login"]),
    _ => command.arg("login"),
  };
  let mut talk = Talk::start(command, timeout)?;
  loop {
    if cancelled.load(Ordering::SeqCst) {
      return Err("Cancelled".into());
    }
    match talk.child.try_wait() {
      Ok(Some(status)) if status.success() => return Ok(()),
      Ok(Some(_)) => return Err(format!("{} did not finish signing in", label(provider))),
      Ok(None) if Instant::now() >= talk.until => return Err("The sign-in took too long. Try again.".into()),
      Ok(None) => std::thread::sleep(POLL),
      Err(e) => return Err(e.to_string()),
    }
  }
}

/// Signs out and deletes the folder Annoto made for the account. The tool's own sign-in is never touched.
fn forget(ai: &AiState, account: &Account) {
  let Some(folder) = &account.folder else { return };
  if let Ok(bin) = find_cli(account.provider) {
    let mut command = program(&bin, &profile_env(account, &ai.dir));
    match account.provider {
      Provider::Claude => command.args(["auth", "logout"]),
      _ => command.arg("logout"),
    };
    // Its keys may be in the system's keychain, not in the folder.
    if let Ok(talk) = Talk::start(command, SIGN_OUT_TIMEOUT) {
      talk.find(|_| None::<()>);
    }
  }
  let dir = profile_dir(&ai.dir, folder);
  if let Err(e) = std::fs::remove_dir_all(&dir) {
    if e.kind() != std::io::ErrorKind::NotFound {
      log::warn!("could not delete an account's folder: {e}");
    }
  }
}

fn short_id() -> String {
  new_token()[..ID_LENGTH].into()
}

/// The same person twice would only read the same things twice.
fn already_here(accounts: &[Account], new: &Account) -> bool {
  new.email.is_some() && accounts.iter().any(|a| a.provider == new.provider && a.email == new.email)
}

fn add(app: &AppHandle, provider: Provider, own_login: bool) -> Result<AccountView, String> {
  let ai = app.state::<AiState>();
  let state = app.state::<SignIn>();
  let _busy = state.begin()?;
  let bin = find_cli(provider)?;
  let cwd = work_dir(&ai)?;
  let folder = own_login.then(short_id);
  let account = Account::new(short_id(), provider, folder, new_token());
  let env = profile_env(&account, &ai.dir);
  let made = (|| {
    if let Some(folder) = &account.folder {
      private_dir(&profile_dir(&ai.dir, folder)).map_err(|e| e.to_string())?;
      sign_in(provider, &bin, &env, &state.cancelled, SIGN_IN_TIMEOUT)?;
    }
    let seen = account.with_look(look(provider, &bin, &env, &cwd)?);
    let seen = Account { id: seen.email.as_deref().map_or(seen.id.clone(), |email| account_id(provider, email)), ..seen };
    if already_here(&ai.snapshot().accounts, &seen) {
      return Err(format!("{} is already here. To add someone else, sign in as them.", seen.email.unwrap_or_default()));
    }
    if state.cancelled.load(Ordering::SeqCst) {
      return Err("Cancelled".into());
    }
    ai.update(|s| s.accounts.push(seen.clone()))?;
    Ok(seen.view())
  })();
  if made.is_err() {
    forget(&ai, &account);
  }
  made
}

// ── Commands ────────────────────────────────────────────────────────────────

/// Work that waits for a tool runs off the main thread, or the window would freeze.
async fn off_main<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
  tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn ai_accounts(ai: tauri::State<'_, AiState>) -> Vec<AccountView> {
  ai.snapshot().accounts.iter().map(Account::view).collect()
}

#[derive(Serialize)]
pub struct ProviderState {
  installed: bool,
  /// Who the tool is already signed in as.
  email: Option<String>,
}

#[tauri::command]
pub async fn ai_provider(app: AppHandle, provider: Provider) -> Result<ProviderState, String> {
  off_main(move || {
    let Ok(bin) = find_cli(provider) else { return Ok(ProviderState { installed: false, email: None }) };
    let email = match provider {
      Provider::Claude => claude_who(&bin, &[]).ok().and_then(|(email, _)| email),
      _ => look(provider, &bin, &[], &work_dir(&app.state::<AiState>())?).ok().and_then(|l| l.email),
    };
    Ok(ProviderState { installed: true, email })
  })
  .await
}

#[tauri::command]
pub async fn ai_account_add(app: AppHandle, provider: Provider, own_login: bool) -> Result<AccountView, String> {
  off_main(move || add(&app, provider, own_login)).await
}

#[tauri::command]
pub fn ai_account_cancel(state: tauri::State<'_, SignIn>) {
  state.cancelled.store(true, Ordering::SeqCst);
}

/// The person's own command, as a new account or in place of `id`'s.
#[tauri::command]
pub fn ai_account_command(ai: tauri::State<'_, AiState>, id: Option<String>, command: String) -> Result<AccountView, String> {
  let command = command.trim().to_string();
  if command.is_empty() {
    return Err("Write the command first".into());
  }
  if let Some(id) = id {
    return change(&ai, &id, |a| Account { command, ..a.clone() }).map(|a| a.view());
  }
  let account = Account { command, ..Account::new(short_id(), Provider::Command, None, new_token()) };
  ai.update(|s| s.accounts.push(account.clone()))?;
  Ok(account.view())
}

#[tauri::command]
pub async fn ai_account_look(app: AppHandle, id: String) -> Result<AccountView, String> {
  off_main(move || look_again(&app.state::<AiState>(), &id).map(|a| a.view())).await
}

/// The tool's own sign-in once more, for an account that is signed out: sign-ins end after a while.
#[tauri::command]
pub async fn ai_account_sign_in(app: AppHandle, id: String) -> Result<AccountView, String> {
  off_main(move || {
    let ai = app.state::<AiState>();
    let state = app.state::<SignIn>();
    let _busy = state.begin()?;
    let account = ai.snapshot().accounts.into_iter().find(|a| a.id == id).ok_or("This account is gone")?;
    sign_in(account.provider, &find_cli(account.provider)?, &profile_env(&account, &ai.dir), &state.cancelled, SIGN_IN_TIMEOUT)?;
    look_again(&ai, &id).map(|a| a.view())
  })
  .await
}

#[tauri::command]
pub fn ai_account_connector(ai: tauri::State<'_, AiState>, refresh: tauri::State<'_, RefreshState>, id: String, connector: String, on: bool) -> Result<AccountView, String> {
  let changed = change(&ai, &id, |a| {
    let connectors = a.connectors.iter().cloned().map(|c| if c.id == connector { crate::ai_accounts::Connector { on, ..c } } else { c }).collect();
    Account { connectors, ..a.clone() }
  })?;
  if !on {
    refresh.stop(&id); // a reading under way has it: it begins again without
  }
  Ok(changed.view())
}

/// What the account is for, as the person says it; None: nothing in particular.
#[tauri::command]
pub fn ai_account_role(ai: tauri::State<'_, AiState>, id: String, role: Option<String>) -> Result<AccountView, String> {
  let role = role.as_deref().and_then(role_name);
  change(&ai, &id, |a| Account { role, ..a.clone() }).map(|a| a.view())
}

#[tauri::command]
pub async fn ai_account_remove(app: AppHandle, id: String) -> Result<(), String> {
  off_main(move || {
    let ai = app.state::<AiState>();
    let Some(account) = ai.snapshot().accounts.into_iter().find(|a| a.id == id) else { return Ok(()) };
    ai.update(|s| s.accounts.retain(|a| a.id != id))?;
    app.state::<RefreshState>().stop_and_wait(&id); // or the tool would write in the folder being deleted
    forget(&ai, &account);
    Ok(())
  })
  .await
}

#[cfg(all(test, unix))]
pub(crate) mod tests {
  use super::*;

  /// Writes a shell script that a test runs at once. A child process does the writing: a file this process has open
  /// is handed on when another test starts a program at that moment, and Linux refuses to run a file that is still
  /// open for writing ("Text file busy").
  pub(crate) fn write_script(path: &Path, body: &str) {
    let write = r##"printf '#!/bin/sh\n%s\n' "$1" > "$0" && chmod 755 "$0""##;
    assert!(Command::new("/bin/sh").args(["-c", write]).arg(path).arg(body).status().unwrap().success());
  }

  /// A stand-in for a tool: a shell script in its own folder.
  fn script(name: &str, body: &str) -> String {
    let dir = std::env::temp_dir().join(format!("annoto-tool-{name}-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join(name);
    write_script(&path, body);
    path.to_string_lossy().into_owned()
  }

  #[test]
  fn looking_at_claude_reads_who_and_what_then_stops_it() {
    let bin = script("claude-look", r#"if [ "$1" = auth ]; then echo "{\"loggedIn\":true,\"email\":\"$WHO\"}"; exit; fi
echo '{"type":"system","subtype":"init","mcp_servers":[{"name":"claude.ai Gmail"}],"tools":["mcp__claude_ai_Gmail__get_thread"]}'
sleep 30"#);
    let started = Instant::now();
    let seen = look(Provider::Claude, &bin, &[("WHO", "ada@example.com".into())], &std::env::temp_dir()).unwrap();
    assert_eq!(seen.email.as_deref(), Some("ada@example.com"));
    assert_eq!(seen.connectors[0].tools, vec!["mcp__claude_ai_Gmail__get_thread"]);
    assert!(started.elapsed() < Duration::from_secs(5), "it does not wait for the run to end");
  }

  #[test]
  fn claude_waits_for_its_connectors_before_it_lists_them() {
    let bin = script("claude-wait", r#"if [ "$1" = auth ]; then echo '{"loggedIn":true}'; exit; fi
[ "$MCP_CONNECTION_NONBLOCKING" = 0 ] && [ "$MCP_CONNECT_TIMEOUT_MS" -gt 5000 ] && all='{"name":"claude.ai Gmail"}'
echo "{\"type\":\"system\",\"subtype\":\"init\",\"mcp_servers\":[$all],\"tools\":[\"mcp__claude_ai_Gmail__get_thread\"]}""#);
    let seen = look(Provider::Claude, &bin, &[], &std::env::temp_dir()).unwrap();
    assert_eq!(seen.connectors.len(), 1, "without the wait the list comes out empty");
  }

  #[test]
  fn the_same_person_is_added_once_per_provider() {
    let account = |provider, email: Option<&str>| Account { email: email.map(Into::into), ..Account::new("x".into(), provider, None, "t".into()) };
    let have = [account(Provider::Claude, Some("ada@example.com")), account(Provider::Claude, None)];
    assert!(already_here(&have, &account(Provider::Claude, Some("ada@example.com"))));
    assert!(!already_here(&have, &account(Provider::Chatgpt, Some("ada@example.com"))));
    assert!(!already_here(&have, &account(Provider::Claude, Some("maya@example.com"))));
    assert!(!already_here(&have, &account(Provider::Claude, None)), "an unknown person is not the same one");
  }

  #[test]
  fn an_account_is_never_read_as_someone_else() {
    let account = Account { email: Some("ada@example.com".into()), ..Account::new("x".into(), Provider::Claude, None, "t".into()) };
    let seen = |email: Option<&str>| Look { email: email.map(Into::into), plan: None, connectors: vec![], others: vec![] };
    assert_eq!(someone_else(&account, &seen(Some("Ada@example.com"))), None);
    assert_eq!(someone_else(&Account { email: None, ..account.clone() }, &seen(Some("maya@example.com"))), None, "an account from an earlier version learns who it is");
    assert!(someone_else(&account, &seen(Some("maya@example.com"))).unwrap().contains("sign in again as ada@example.com"));
  }

  #[test]
  fn looking_at_codex_talks_to_its_app_server() {
    let bin = script("codex-look", r#"while read -r line; do case "$line" in
*initialize\"*) echo '{"id":1,"result":{}}';;
*account/read*) echo '{"method":"account/updated","params":{}}'; echo '{"id":2,"result":{"account":{"type":"chatgpt","email":"ada@example.com","planType":"plus"}}}';;
*mcpServerStatus*) echo '{"id":3,"result":{"data":[{"name":"codex_apps","tools":{"a":{"name":"gmail.search","annotations":{"readOnlyHint":true},"_meta":{"connector_id":"connector_1","connector_name":"Gmail"}}}}]}}';;
esac; done"#);
    let seen = look(Provider::Chatgpt, &bin, &[], &std::env::temp_dir()).unwrap();
    assert_eq!((seen.email.as_deref(), seen.plan.as_deref(), seen.connectors[0].name.as_str()), (Some("ada@example.com"), Some("plus"), "Gmail"));
  }

  #[test]
  fn a_signed_out_tool_says_so() {
    let bin = script("claude-out", "echo '{\"loggedIn\":false}'");
    assert_eq!(look(Provider::Claude, &bin, &[], &std::env::temp_dir()), Err(SIGNED_OUT.into()));
  }

  #[test]
  fn signing_in_waits_for_the_tool_and_can_be_cancelled() {
    let no = AtomicBool::new(false);
    let soon = Duration::from_secs(5);
    assert_eq!(sign_in(Provider::Claude, &script("in-ok", "[ \"$1 $2\" = 'auth login' ] && sleep 0.3"), &[], &no, soon), Ok(()));
    assert!(sign_in(Provider::Chatgpt, &script("in-no", "exit 1"), &[], &no, soon).unwrap_err().contains("Codex did not finish"));
    assert!(sign_in(Provider::Claude, &script("in-slow", "sleep 9"), &[], &no, Duration::from_millis(300)).unwrap_err().contains("too long"));
    let started = Instant::now();
    assert_eq!(sign_in(Provider::Claude, &script("in-cancel", "sleep 9"), &[], &AtomicBool::new(true), soon), Err("Cancelled".into()));
    assert!(started.elapsed() < Duration::from_secs(2));
  }

  /// Against the tools on this computer, as they are signed in: `cargo test --lib live_look -- --ignored --nocapture`.
  #[test]
  #[ignore]
  fn live_look() {
    for provider in [Provider::Claude, Provider::Chatgpt] {
      let started = Instant::now();
      let seen = find_cli(provider).and_then(|bin| look(provider, &bin, &[], &std::env::temp_dir()));
      println!("{provider:?} in {:?}", started.elapsed());
      match seen {
        Ok(l) => println!("  signed in: {}, {} other servers, {}", l.email.is_some(), l.others.len(), l.connectors.iter().map(|c| format!("{} ({} tools, {} refused, on: {})", c.name, c.tools.len(), c.refused.len(), c.on)).collect::<Vec<_>>().join(", ")),
        Err(e) => println!("  {e}"),
      }
    }
  }
}
