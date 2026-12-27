//! The AI accounts that fill the Home (docs/ai.md): which tool reads (Claude Code, Codex, or a command the
//! person wrote), as whom, and which of that account's connectors it may use. Signing in is always the tool's own
//! flow in the browser: Annoto starts it and never sees a password or a token. An account added in Annoto keeps the
//! tool's settings in a folder of its own, so two accounts of one provider sit side by side.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};

/// What a run is asked. The rules themselves come from `home_get_items` (src/lib/mcp/rules.ts).
const PROMPT: &str = "Refresh the Annoto home feed now: call home_get_items, follow its rules, then call home_set_items once per source.";
/// The account a refresh command saved by an earlier version became: its rows keep their plain source names.
pub const MAIN: &str = "main";
const PROFILES_DIR: &str = "ai-accounts";
/// A role is a heading on the Home, not a sentence.
const ROLE_MAX: usize = 24;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Provider {
  Claude,
  Chatgpt,
  Command,
}

impl Provider {
  /// The command-line tool to look for; None for the person's own command.
  pub fn cli(self) -> Option<&'static str> {
    match self {
      Provider::Claude => Some("claude"),
      Provider::Chatgpt => Some("codex"),
      Provider::Command => None,
    }
  }

  /// The variable that moves the tool's settings, sign-in included, to another folder.
  fn profile_var(self) -> Option<&'static str> {
    match self {
      Provider::Claude => Some("CLAUDE_CONFIG_DIR"),
      Provider::Chatgpt => Some("CODEX_HOME"),
      Provider::Command => None,
    }
  }
}

/// A chat, mailbox or tracker connected to the account, with the tools of it that only read.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Connector {
  pub id: String,
  pub name: String,
  pub on: bool,
  /// Empty when it is not connected: never signed in to, or gone since.
  pub tools: Vec<String>,
  /// Its other tools, which a run refuses by name.
  #[serde(default)]
  pub refused: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Account {
  pub id: String,
  pub provider: Provider,
  /// Signed in from Annoto: the folder in `ai-accounts` that holds its sign-in. None: whoever the tool is already signed in as.
  #[serde(default)]
  pub folder: Option<String>,
  /// This account's own token for Annoto's endpoint: it fills the Home and reads no notes, and says who is writing.
  pub token: String,
  #[serde(default)]
  pub email: Option<String>,
  #[serde(default)]
  pub plan: Option<String>,
  /// What it is for, in the person's words ("Work"): the Home groups by it.
  #[serde(default)]
  pub role: Option<String>,
  #[serde(default)]
  pub connectors: Vec<Connector>,
  /// Every other MCP server the tool starts with, which a run refuses whole.
  #[serde(default)]
  pub others: Vec<String>,
  /// Its connectors have been read at least once.
  #[serde(default)]
  pub looked: bool,
  #[serde(default)]
  pub command: String,
}

/// An account as the settings page shows it: everything but the token and the tool names.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountView {
  id: String,
  provider: Provider,
  own_login: bool,
  email: Option<String>,
  plan: Option<String>,
  role: Option<String>,
  looked: bool,
  command: String,
  connectors: Vec<ConnectorView>,
}

#[derive(Clone, Debug, Serialize)]
struct ConnectorView {
  id: String,
  name: String,
  on: bool,
  ready: bool,
  /// The feed source its rows go under, as the run is told.
  source: String,
}

impl Account {
  pub fn new(id: String, provider: Provider, folder: Option<String>, token: String) -> Self {
    Self { id, provider, folder, token, email: None, plan: None, role: None, connectors: vec![], others: vec![], looked: false, command: String::new() }
  }

  pub fn view(&self) -> AccountView {
    AccountView {
      id: self.id.clone(),
      provider: self.provider,
      own_login: self.folder.is_some(),
      email: self.email.clone(),
      plan: self.plan.clone(),
      role: self.role.clone(),
      looked: self.looked,
      command: self.command.clone(),
      // Before the first look there are only names an earlier version was told to read.
      connectors: self.connectors.iter().filter(|_| self.looked).map(|c| ConnectorView { id: c.id.clone(), name: c.name.clone(), on: c.on, ready: !c.tools.is_empty(), source: source_id(&c.name) }).collect(),
    }
  }

  /// What was just read from the tool, keeping the person's choice for each connector. One that appears later starts off:
  /// nothing is read that the person has not seen in the list.
  pub fn with_look(&self, look: Look) -> Self {
    let first = !self.looked && self.connectors.is_empty();
    let mut connectors: Vec<Connector> = look
      .connectors
      .into_iter()
      .map(|c| Connector { on: self.connectors.iter().find(|o| o.id == c.id).map_or(first && c.on, |o| o.on), ..c })
      .collect();
    // One that is on and gone keeps its place: it is read again once it is back.
    let gone: Vec<Connector> = self.connectors.iter().filter(|o| o.on && !connectors.iter().any(|c| c.id == o.id)).map(|o| Connector { tools: vec![], refused: vec![], ..o.clone() }).collect();
    connectors.extend(gone);
    Self { email: look.email, plan: look.plan, connectors, others: look.others, looked: true, ..self.clone() }
  }

  /// Whether to start a run: it looks first, so what is on may not be connected right now.
  pub fn is_ready(&self) -> bool {
    match self.provider {
      Provider::Command => !self.command.trim().is_empty(),
      _ => !self.looked || self.connectors.iter().any(|c| c.on),
    }
  }

  /// Whether a run has anything to read.
  pub fn can_read(&self) -> bool {
    self.active().next().is_some()
  }

  fn active(&self) -> impl Iterator<Item = &Connector> {
    self.connectors.iter().filter(|c| c.on && !c.tools.is_empty())
  }
}

/// A role as it is kept: one line, no longer than a heading. None when nothing is left of it.
pub fn role_name(typed: &str) -> Option<String> {
  let line = typed.split_whitespace().collect::<Vec<_>>().join(" ");
  let short: String = line.chars().take(ROLE_MAX).collect();
  Some(short.trim_end().to_string()).filter(|r| !r.is_empty())
}

/// "Google Drive" is `google-drive`, as `home_set_items` takes it (src/lib/mcp/tools.ts SOURCE_RE).
fn source_id(name: &str) -> String {
  const MAX: usize = 40;
  let dashed: String = name.chars().map(|c| if c.is_ascii_alphanumeric() { c.to_ascii_lowercase() } else { '-' }).collect();
  dashed.split('-').filter(|w| !w.is_empty()).collect::<Vec<_>>().join("-").chars().take(MAX).collect()
}

/// The same account has the same id on every computer. The Home's rows sync, and carry the id of the account that read
/// them: with ids made up on each computer, one mailbox read by two of them would list everything twice.
/// MAIN is the exception; the Home then goes by whose mailbox a source says it is (src/lib/feed/source.ts `doubles`).
pub fn account_id(provider: Provider, email: &str) -> String {
  const BYTES: usize = 4;
  let digest = Sha256::digest(format!("{provider:?}:{}", email.trim().to_lowercase()));
  digest.iter().take(BYTES).map(|b| format!("{b:02x}")).collect()
}

/// The folder of an account signed in from Annoto.
pub fn profile_dir(dir: &Path, folder: &str) -> PathBuf {
  dir.join(PROFILES_DIR).join(folder)
}

/// What the tool needs in its environment to act as this account.
pub fn profile_env(account: &Account, dir: &Path) -> Vec<(&'static str, String)> {
  match (&account.folder, account.provider.profile_var()) {
    (Some(folder), Some(var)) => vec![(var, profile_dir(dir, folder).to_string_lossy().into_owned())],
    _ => vec![],
  }
}

/// An account's refresh command from an earlier version. The Claude Code preset, as Annoto wrote it, becomes a Claude
/// account that reads what the preset read; anything else keeps running as it is.
pub fn from_command(command: &str, token: String) -> Option<Account> {
  let command = command.trim();
  if command.is_empty() {
    return None;
  }
  Some(match preset_connectors(command) {
    Some(connectors) => Account { connectors, ..Account::new(MAIN.into(), Provider::Claude, None, token) },
    None => Account { command: command.into(), ..Account::new(MAIN.into(), Provider::Command, None, token) },
  })
}

/// What Annoto's own preset read; None for any other command, with a tool added by hand or another account's folder in front.
fn preset_connectors(command: &str) -> Option<Vec<Connector>> {
  const OURS: &[(&str, &str)] = &[("claude_ai_Slack", "Slack"), ("claude_ai_Gmail", "Gmail"), ("claude_ai_ClickUp", "ClickUp")];
  let bin = command.split(" -p ").next()?.trim().trim_matches('"');
  let starts_claude = !bin.contains('=') && matches!(bin.rsplit(['/', '\\']).next(), Some("claude" | "claude.exe"));
  let allowed: Vec<&str> = command.split("--allowedTools \"").nth(1)?.split('"').next()?.split_whitespace().collect();
  let of = |tool: &str, id: &str| tool.starts_with(&format!("mcp__{id}__"));
  let known = |tool: &&str| *tool == "ToolSearch" || of(tool, "annoto_feed") || OURS.iter().any(|(id, _)| of(tool, id));
  if !starts_claude || !command.contains(PROMPT) || !allowed.iter().all(known) {
    return None;
  }
  let read = OURS.iter().filter(|(id, _)| allowed.iter().any(|t| of(t, id)));
  Some(read.map(|(id, name)| Connector { id: id.to_string(), name: name.to_string(), on: true, tools: vec![], refused: vec![] }).collect())
}

// ── What an account has ─────────────────────────────────────────────────────

/// Who the tool is signed in as and what is connected to that account.
#[derive(Debug, PartialEq)]
pub struct Look {
  pub email: Option<String>,
  pub plan: Option<String>,
  pub connectors: Vec<Connector>,
  pub others: Vec<String>,
}

/// Words that say a tool reads. Claude Code lists tools by name only, so a tool is used when its name says it reads: one
/// with an unknown verb stays out.
const READS: &[&str] = &["search", "read", "get", "list", "find", "filter", "fetch", "lookup"];
const READS_LAST: &[&str] = &["search", "lookup", "fetch"];
/// Words that say it may do anything else: change something, do two things at once (`get_or_create`), or open an address,
/// which could carry what was read to whoever wrote the message.
const DOES_MORE: &[&str] = &[
  "and", "or", "url", "web", "create", "add", "update", "edit", "delete", "remove", "send", "reply", "post", "set", "write", "move", "copy",
  "share", "archive", "upload", "replace", "mark", "assign", "invite", "run", "execute", "merge", "close", "forward", "schedule", "save",
  "rename", "attach", "trigger", "trash", "apply", "request", "respond", "submit", "publish", "import", "export", "download", "start",
  "stop", "clear", "patch", "put", "resolve", "label", "react", "make", "insert", "drop", "reset", "cancel", "book", "subscribe",
  "unsubscribe", "dismiss", "approve", "reject",
];
/// Known to only read, whatever the words say.
const KNOWN: &[&str] = &["search public and private", "resolve assignees"];

/// `getJiraIssue`, `slack_read_thread` and `notion-search` as lowercase words.
fn words(name: &str) -> Vec<String> {
  let spaced: String = name.chars().flat_map(|c| if c.is_ascii_uppercase() { vec![' ', c.to_ascii_lowercase()] } else if c.is_ascii_alphanumeric() { vec![c] } else { vec![' '] }).collect();
  spaced.split_whitespace().map(str::to_string).collect()
}

fn only_reads(tool: &str, connector: &str) -> bool {
  // "ClickUp" is click, up and clickup.
  let mut service = words(connector);
  service.push(service.concat());
  let all = words(tool);
  let own: Vec<&str> = all.iter().map(String::as_str).skip_while(|w| service.iter().any(|s| s == w)).collect();
  if KNOWN.contains(&own.join(" ").as_str()) {
    return true;
  }
  let reads = own.first().is_some_and(|w| READS.contains(w)) || own.last().is_some_and(|w| READS_LAST.contains(w));
  reads && !own.iter().any(|w| DOES_MORE.contains(w))
}

/// Names that go on a command line or into Codex's settings: nothing that could be read as more than a name.
fn is_plain(name: &str) -> bool {
  !name.is_empty() && name.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.'))
}

/// On from the start: where people wait for an answer or tasks live. The rest (files, calendars) is a click away.
fn for_the_home(name: &str) -> bool {
  const KINDS: &[&str] = &[
    "slack", "teams", "discord", "gmail", "mail", "outlook", "microsoft", "linear", "jira", "atlassian", "clickup", "asana", "github", "gitlab",
    "trello", "todoist", "monday", "basecamp", "intercom", "front",
  ];
  name.to_lowercase().split(|c: char| !c.is_alphanumeric()).any(|w| KINDS.contains(&w))
}

/// Claude Code's `auth status --json`; None when nobody is signed in.
pub fn claude_account(stdout: &str) -> Option<(Option<String>, Option<String>)> {
  let status: Value = serde_json::from_str(stdout.get(stdout.find('{')?..=stdout.rfind('}')?)?).ok()?;
  let field = |name: &str| status[name].as_str().filter(|s| !s.is_empty()).map(str::to_string);
  status["loggedIn"].as_bool().unwrap_or(false).then(|| (field("email"), field("subscriptionType")))
}

/// The account's connectors in Claude Code's first line of a run (`system`/`init`), before it has asked the model
/// anything, and every other server it starts with.
pub fn claude_connectors(line: &str) -> Option<(Vec<Connector>, Vec<String>)> {
  let init: Value = serde_json::from_str(line).ok()?;
  if init["type"] != "system" || init["subtype"] != "init" {
    return None;
  }
  let tools: Vec<&str> = init["tools"].as_array()?.iter().filter_map(Value::as_str).collect();
  let (mut connectors, mut others) = (vec![], vec![]);
  for server in init["mcp_servers"].as_array()? {
    let Some(full) = server["name"].as_str() else { continue };
    let id: String = full.chars().map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '-' { c } else { '_' }).collect();
    let prefix = format!("mcp__{id}__");
    let all: Vec<&str> = tools.iter().copied().filter(|t| t.starts_with(&prefix)).collect();
    let name = full.strip_prefix("claude.ai ").filter(|_| all.iter().all(|t| is_plain(t)));
    let (reading, refused): (Vec<&str>, Vec<&str>) = all.iter().copied().partition(|t| name.is_some_and(|n| only_reads(&t[prefix.len()..], n)));
    match name {
      // Connected, with nothing that only reads: nothing the Home could use.
      Some(name) if all.is_empty() || !reading.is_empty() => {
        let here = !reading.is_empty() || server["status"] == "pending";
        let own = |list: Vec<&str>| list.into_iter().map(str::to_string).collect();
        connectors.push(Connector { id, name: name.into(), on: here && for_the_home(name), tools: own(reading), refused: own(refused) });
      }
      _ => others.push(id),
    }
  }
  Some((connectors, others))
}

/// Codex's answers to `account/read` and `mcpServerStatus/list`. Each tool says itself whether it only reads.
pub fn codex_look(account: &Value, servers: &Value) -> Option<Look> {
  let who = &account["account"];
  if who.is_null() {
    return None;
  }
  let text = |v: &Value| v.as_str().map(str::to_string);
  let tools = servers["data"].as_array().into_iter().flatten().filter(|s| s["name"] == "codex_apps").filter_map(|s| s["tools"].as_object()).flat_map(|t| t.values());
  let mut connectors: Vec<Connector> = vec![];
  for tool in tools {
    let (Some(id), Some(name), Some(tool_name)) = (tool["_meta"]["connector_id"].as_str(), tool["_meta"]["connector_name"].as_str(), tool["name"].as_str()) else { continue };
    // `connector_openai_*` are Codex's own (settings, plugins), not places people write to.
    if !is_plain(id) || !is_plain(tool_name) || id.starts_with("connector_openai_") || tool["annotations"]["readOnlyHint"] != true {
      continue;
    }
    match connectors.iter_mut().find(|c| c.id == id) {
      Some(c) => c.tools.push(tool_name.into()),
      None => connectors.push(Connector { id: id.into(), name: name.into(), on: for_the_home(name), tools: vec![tool_name.into()], refused: vec![] }),
    }
  }
  connectors.sort_by(|a, b| a.name.cmp(&b.name));
  Some(Look { email: text(&who["email"]), plan: text(&who["planType"]), connectors, others: vec![] })
}

// ── Running one ─────────────────────────────────────────────────────────────

/// Claude Code without the person's hooks (a hook sees all a run reads) and with no copy of the run kept on disk.
pub const CLAUDE_ALONE: [&str; 3] = ["--no-session-persistence", "--settings", "{\"disableAllHooks\":true}"];

/// The run reads text anyone can send the person, so it is confined: no files, no shell, no questions, only Annoto's
/// two feed tools and the reading tools of the connectors turned on.
pub fn run_args(account: &Account, endpoint: &str, config: &Path) -> Vec<String> {
  let names: Vec<String> = account.active().map(|c| format!("{} (source {})", c.name, source_id(&c.name))).collect();
  let prompt = format!("{PROMPT} Read only these connectors: {}.", names.join(", "));
  let args = |list: &[&str]| list.iter().map(|a| a.to_string()).collect::<Vec<_>>();
  match account.provider {
    Provider::Claude => {
      let tools: Vec<&str> = ["ToolSearch", "mcp__annoto_feed__home_get_items", "mcp__annoto_feed__home_set_items"]
        .into_iter()
        .chain(account.active().flat_map(|c| c.tools.iter().map(String::as_str)))
        .collect();
      // What the person allowed Claude Code for their own work holds here too, and only a refusal beats it. The options
      // that would leave their settings out (`--restricted`, `--setting-sources`) leave out the account's connectors as well.
      let refused: Vec<String> = ["annoto".to_string()]
        .into_iter()
        .chain(account.others.iter().filter(|o| *o != "annoto").cloned())
        .chain(account.connectors.iter().filter(|c| !c.on || c.tools.is_empty()).map(|c| c.id.clone()))
        .map(|server| format!("mcp__{server}"))
        .chain(account.active().flat_map(|c| c.refused.iter().cloned()))
        .collect();
      // With ToolSearch the connectors' tools stay deferred: 45k tokens of context instead of 316k.
      let mut all = args(&["-p", &prompt, "--mcp-config", &config.to_string_lossy(), "--model", "sonnet", "--tools", "ToolSearch", "--permission-mode", "dontAsk"]);
      all.extend(args(&CLAUDE_ALONE));
      all.extend(args(&["--allowedTools", &tools.join(" "), "--disallowedTools", &refused.join(" ")]));
      all
    }
    Provider::Chatgpt => {
      const OFF: &[&str] = &[
        "shell_tool", "unified_exec", "browser_use", "browser_use_external", "computer_use", "in_app_browser", "image_generation", "multi_agent",
        "hooks", "view_image", "goals",
      ];
      let off: Vec<&str> = OFF.iter().flat_map(|f| ["--disable", f]).collect();
      let mut all = args(&["exec", "--ignore-user-config", "--ephemeral", "--skip-git-repo-check", "-s", "read-only"]);
      all.extend(args(&off));
      all.extend(args(&[
        "-c", "approval_policy=\"never\"", "-c", "web_search=\"disabled\"", "-c", &format!("apps={}", codex_apps(account)),
        "-c", &format!("mcp_servers.annoto_feed.url=\"{endpoint}\""), "-c", "mcp_servers.annoto_feed.bearer_token_env_var=\"ANNOTO_FEED_TOKEN\"",
        "-c", "mcp_servers.annoto_feed.default_tools_approval_mode=\"approve\"", &prompt,
      ]));
      all
    }
    Provider::Command => vec![],
  }
}

/// Codex's `apps` setting as one table: everything off but the reading tools of the connectors turned on. One inline
/// table, since a dotted `-c` key cannot hold a tool name with a dot in it.
fn codex_apps(account: &Account) -> String {
  let apps = account.active().map(|c| {
    let tools: Vec<String> = c.tools.iter().map(|t| format!("\"{t}\"={{enabled=true,approval_mode=\"approve\"}}")).collect();
    format!(",\"{}\"={{enabled=true,default_tools_enabled=false,tools={{{}}}}}", c.id, tools.join(","))
  });
  format!("{{_default={{enabled=false}}{}}}", apps.collect::<String>())
}

#[cfg(test)]
mod tests {
  use super::*;
  use serde_json::json;

  fn connector(id: &str, name: &str, on: bool, tools: &[&str]) -> Connector {
    Connector { id: id.into(), name: name.into(), on, tools: tools.iter().map(|t| t.to_string()).collect(), refused: vec![] }
  }

  #[test]
  fn a_tool_is_used_only_when_its_name_says_it_reads() {
    for (tool, connector) in [
      ("search_threads", "Gmail"), ("get_message", "Gmail"), ("slack_read_thread", "Slack"), ("slack_search_public_and_private", "Slack"),
      ("clickup_filter_tasks", "ClickUp"), ("clickup_resolve_assignees", "ClickUp"), ("getJiraIssue", "Atlassian"),
      ("searchJiraIssuesUsingJql", "Atlassian"), ("notion-fetch", "Notion"), ("outlook_email_search", "Microsoft 365"), ("list_issues", "Linear"),
    ] {
      assert!(only_reads(tool, connector), "{tool} reads");
    }
    for (tool, connector) in [
      ("send_message", "Gmail"), ("reply", "Gmail"), ("trash_thread", "Gmail"), ("mark_thread_spam", "Gmail"), ("download_gmail_attachment", "Gmail"),
      ("slack_send_message", "Slack"), ("clickup_add_task_to_list", "ClickUp"), ("clickup_reorder_list", "ClickUp"), ("get_or_create_label", "Gmail"),
      ("search_and_replace", "Docs"), ("respond_to_event", "Google Calendar"), ("frobnicate_thread", "Slack"), ("", "Slack"),
      ("resolve_review_thread", "GitHub"), ("query_database", "Harbor DB"), ("search_and_unsubscribe", "Gmail"), ("fetch_url", "Fetch"), ("web_fetch", "Fetch"),
    ] {
      assert!(!only_reads(tool, connector), "{tool} may do more than read");
    }
  }

  #[test]
  fn claude_connectors_come_from_the_first_line_with_their_reading_tools() {
    let line = json!({ "type": "system", "subtype": "init",
      "mcp_servers": [{ "name": "claude.ai Gmail", "status": "connected" }, { "name": "claude.ai Google Drive", "status": "connected" },
        { "name": "claude.ai Slack", "status": "needs-auth" }, { "name": "claude.ai Linear", "status": "pending" }, { "name": "claude.ai Mailer", "status": "connected" },
        { "name": "annoto", "status": "connected" }, { "name": "plugin:tools:browser", "status": "connected" }],
      "tools": ["Bash", "mcp__claude_ai_Gmail__search_threads", "mcp__claude_ai_Gmail__send_message", "mcp__claude_ai_Google_Drive__search_files",
        "mcp__claude_ai_Mailer__send_message", "mcp__annoto__search", "mcp__plugin_tools_browser__read_page"] }).to_string();
    let (connectors, others) = claude_connectors(&line).unwrap();
    assert_eq!(connectors, vec![
      Connector { refused: vec!["mcp__claude_ai_Gmail__send_message".into()], ..connector("claude_ai_Gmail", "Gmail", true, &["mcp__claude_ai_Gmail__search_threads"]) },
      connector("claude_ai_Google_Drive", "Google Drive", false, &["mcp__claude_ai_Google_Drive__search_files"]),
      connector("claude_ai_Slack", "Slack", false, &[]),
      connector("claude_ai_Linear", "Linear", true, &[]),
    ]);
    assert_eq!(others, ["claude_ai_Mailer", "annoto", "plugin_tools_browser"], "all that is not a connector the Home can use");
    assert_eq!(claude_connectors("{\"type\":\"assistant\"}"), None);
    assert_eq!(claude_connectors("Welcome back"), None);
  }

  #[test]
  fn chats_mail_and_trackers_are_on_from_the_start() {
    for name in ["Gmail", "Proton Mail", "Microsoft 365", "Atlassian Rovo", "GitHub"] {
      assert!(for_the_home(name), "{name}");
    }
    for name in ["Google Drive", "Mailchimp", "Frontify", "Notion"] {
      assert!(!for_the_home(name), "{name}");
    }
  }

  #[test]
  fn claude_account_reads_who_is_signed_in() {
    let out = "Welcome back\n{\"loggedIn\":true,\"email\":\"ada@example.com\",\"subscriptionType\":\"max\"}\n";
    assert_eq!(claude_account(out), Some((Some("ada@example.com".into()), Some("max".into()))));
    assert_eq!(claude_account("{\"loggedIn\":false}"), None);
    assert_eq!(claude_account("command not found"), None);
  }

  #[test]
  fn codex_look_keeps_what_says_it_only_reads() {
    let tool = |name: &str, id: &str, label: &str, reads: bool| json!({ "name": name, "annotations": { "readOnlyHint": reads }, "_meta": { "connector_id": id, "connector_name": label } });
    let servers = json!({ "data": [{ "name": "other", "tools": { "x": tool("x.get", "connector_9", "Other", true) } }, { "name": "codex_apps", "tools": {
      "a": tool("github.search_issues", "connector_1", "GitHub", true), "b": tool("github.create_issue", "connector_1", "GitHub", false),
      "c": tool("pets.adopt", "connector_openai_pets", "Pets", true), "d": tool("bad\"name", "connector_2", "Bad", true) } }] });
    let look = codex_look(&json!({ "account": { "type": "chatgpt", "email": "ada@example.com", "planType": "plus" } }), &servers).unwrap();
    assert_eq!(look, Look { email: Some("ada@example.com".into()), plan: Some("plus".into()), connectors: vec![connector("connector_1", "GitHub", true, &["github.search_issues"])], others: vec![] });
    assert_eq!(codex_look(&json!({ "account": null }), &servers), None);
  }

  #[test]
  fn an_account_has_one_id_everywhere() {
    let id = account_id(Provider::Claude, "Ada@example.com ");
    assert_eq!((id.len(), &id), (8, &account_id(Provider::Claude, "ada@example.com")));
    assert_ne!(id, account_id(Provider::Chatgpt, "ada@example.com"));
  }

  #[test]
  fn looking_again_keeps_the_persons_choices_and_turns_nothing_new_on() {
    let look = |connectors| Look { email: None, plan: None, connectors, others: vec!["annoto".into()] };
    let new = Account::new("a1".into(), Provider::Claude, Some("f1".into()), "t".into());
    let account = new.with_look(look(vec![connector("s", "Slack", true, &["old"]), connector("g", "Gmail", true, &["x"]), connector("d", "Drive", false, &["y"])]));
    assert_eq!(account.connectors.iter().map(|c| c.on).collect::<Vec<_>>(), [true, true, false], "the first look goes by what each is for");

    let off = Account { connectors: account.connectors.iter().cloned().map(|c| Connector { on: c.id == "g", ..c }).collect(), role: role_name("Work"), ..account };
    let seen = off.with_look(look(vec![connector("s", "Slack", true, &["new"]), connector("l", "Linear", true, &["z"])]));
    assert_eq!(seen.connectors, vec![connector("s", "Slack", false, &["new"]), connector("l", "Linear", false, &["z"]), connector("g", "Gmail", true, &[])]);
    assert!(seen.looked && seen.is_ready() && !seen.can_read(), "Gmail is looked for again, and is not there to read");
    assert_eq!(seen.view().role.as_deref(), Some("Work"), "what the person says it is for is theirs too");
  }

  #[test]
  fn a_role_is_a_short_line_of_text_or_none() {
    assert_eq!(role_name("  Side   projects\n").as_deref(), Some("Side projects"));
    assert_eq!(role_name(&"è".repeat(200)).map(|r| r.chars().count()), Some(ROLE_MAX));
    assert_eq!(role_name(" \t "), None);
    let earlier: Account = serde_json::from_str(r#"{"id":"a1","provider":"claude","token":"t"}"#).unwrap();
    assert_eq!(earlier.role, None, "accounts from an earlier version have none");
  }

  #[test]
  fn a_run_gets_the_reading_tools_of_the_connectors_turned_on_and_nothing_else() {
    let mut account = Account::new("a1".into(), Provider::Claude, Some("f1".into()), "secret".into());
    account.connectors = vec![
      Connector { refused: vec!["mcp__claude_ai_Gmail__send_message".into()], ..connector("claude_ai_Gmail", "Gmail", true, &["mcp__claude_ai_Gmail__get_thread"]) },
      connector("claude_ai_Slack", "Slack", false, &["mcp__claude_ai_Slack__slack_read_thread"]),
    ];
    account.others = vec!["annoto".into(), "browser".into()];
    let args = run_args(&account, "http://127.0.0.1:1/mcp", Path::new("/tmp/c.json"));
    let after = |flag: &str| args[args.iter().position(|a| a == flag).unwrap() + 1].clone();
    assert_eq!(after("--allowedTools"), "ToolSearch mcp__annoto_feed__home_get_items mcp__annoto_feed__home_set_items mcp__claude_ai_Gmail__get_thread");
    // The person's own allow rules would let these through.
    assert_eq!(after("--disallowedTools"), "mcp__annoto mcp__browser mcp__claude_ai_Slack mcp__claude_ai_Gmail__send_message");
    assert_eq!((after("--tools"), after("--permission-mode"), after("--settings")), ("ToolSearch".into(), "dontAsk".into(), "{\"disableAllHooks\":true}".into()));
    assert!(args.iter().any(|a| a == "--no-session-persistence"));
    assert!(after("-p").ends_with("Read only these connectors: Gmail (source gmail)."));

    let codex = Account { provider: Provider::Chatgpt, connectors: vec![connector("connector_1", "GitHub", true, &["github.search_issues"])], ..account };
    let args = run_args(&codex, "http://127.0.0.1:1/mcp", Path::new("/tmp/c.json"));
    assert!(args.contains(&"apps={_default={enabled=false},\"connector_1\"={enabled=true,default_tools_enabled=false,tools={\"github.search_issues\"={enabled=true,approval_mode=\"approve\"}}}}".to_string()));
    assert!(args.windows(2).any(|w| w == ["--disable", "shell_tool"]) && args.windows(2).any(|w| w == ["-s", "read-only"]));
    assert!(!args.iter().any(|a| a.contains("secret")), "the token never goes on the command line");
  }

  #[test]
  fn an_account_with_everything_off_has_nothing_to_run() {
    let mut account = Account::new("a1".into(), Provider::Claude, Some("f1".into()), "t".into());
    assert!(account.is_ready(), "not looked at yet: the run looks first");
    account.looked = true;
    assert!(!account.is_ready());
    account.connectors = vec![connector("s", "Slack", false, &["x"])];
    assert!(!account.is_ready());
    account.connectors = vec![connector("s", "Slack", true, &["x"])];
    assert!(account.is_ready() && account.can_read());
  }

  #[test]
  fn an_earlier_refresh_command_becomes_an_account() {
    let preset = format!("\"/Users/ada/.local/bin/claude\" -p \"{PROMPT}\" --mcp-config \"$ANNOTO_MCP_CONFIG\" --model sonnet --allowedTools \"ToolSearch mcp__annoto_feed__home_get_items mcp__claude_ai_Slack__slack_read_thread\" --disallowedTools \"mcp__annoto\"");
    let moved = from_command(&preset, "t".into()).unwrap();
    assert_eq!((moved.provider, moved.connectors.iter().map(|c| c.name.as_str()).collect::<Vec<_>>()), (Provider::Claude, vec!["Slack"]));
    let seen = moved.with_look(Look { email: None, plan: None, connectors: vec![connector("claude_ai_Slack", "Slack", false, &["x"]), connector("claude_ai_Linear", "Linear", true, &["y"])], others: vec![] });
    assert_eq!(seen.connectors.iter().map(|c| c.on).collect::<Vec<_>>(), [true, false], "it reads what the preset read, and no more");
    let edited = preset.replace("mcp__claude_ai_Slack__slack_read_thread", "mcp__linear__list_issues");
    let kept = from_command(&edited, "t".into()).unwrap();
    assert_eq!((kept.provider, kept.command.as_str(), kept.id.as_str()), (Provider::Command, edited.as_str(), MAIN));
    let elsewhere = format!("CLAUDE_CONFIG_DIR=/x {}", preset.replace('"', "\""));
    assert_eq!(from_command(&elsewhere, "t".into()).unwrap().provider, Provider::Command, "another account's folder is kept as written");
    assert_eq!(from_command("  ", "t".into()), None);
  }

  #[test]
  fn a_connector_has_one_source_id() {
    assert_eq!((source_id("Gmail"), source_id("Microsoft 365"), source_id("  Jira & Co. ")), ("gmail".into(), "microsoft-365".into(), "jira-co".into()));
  }

  #[test]
  fn an_own_login_lives_in_its_own_folder() {
    let own = Account::new("a1".into(), Provider::Claude, Some("f1".into()), "t".into());
    assert_eq!(profile_env(&own, Path::new("/cfg")), vec![("CLAUDE_CONFIG_DIR", "/cfg/ai-accounts/f1".to_string())]);
    assert_eq!(profile_env(&Account { folder: None, ..own.clone() }, Path::new("/cfg")), vec![]);
    assert_eq!(profile_env(&Account { provider: Provider::Chatgpt, ..own }, Path::new("/cfg"))[0].0, "CODEX_HOME");
  }
}
