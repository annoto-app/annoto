//! Summaries on the computer (meeting recording spec §3, §4.3): Qwen3.5-2B through llama.cpp's
//! `llama-server`, started for each request on a 127.0.0.1 port and stopped after it. The app
//! speaks to it only through the OpenAI-compatible chat API with a JSON schema, so the answer is
//! always well-formed — and the engine could move behind a server later without touching the rest.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use serde_json::{json, Value};

/// The summary model's file in a summary folder (beside the unpacked `llama/`): the one `.gguf` there.
fn model_in(dir: &Path) -> Option<PathBuf> {
  std::fs::read_dir(dir).ok()?.flatten().map(|e| e.path()).find(|p| p.is_file() && p.extension().is_some_and(|x| x == "gguf"))
}
/// Loading the model takes seconds; past this, something is wrong.
const START_TIMEOUT: Duration = Duration::from_secs(120);
/// A merge on a slow CPU can take minutes; past this, give up.
const ANSWER_TIMEOUT: Duration = Duration::from_secs(600);

const PART_SYSTEM: &str = "You read one part of an automatic meeting transcript. Each line is 'mm:ss Who: text', where 'You' is the person taking notes and 'Others' are the other participants. \
The transcription has errors: ignore filler and lines that make no sense. \
Use only what the transcript says: if little is said, write little and give few or no moments. Never invent. \
notes: 1-3 sentences on what was said or decided in this part, with who does what and by when. \
moments: up to 4 key moments in time order; at is the mm:ss of the line where the moment starts, title is 2-5 words, line is one short sentence.";

const WHOLE_SYSTEM: &str = "You get the notes and key moments of the consecutive parts of one meeting, in order, as JSON. \
Use only what the parts say. Never invent moments or times. \
summary: up to 5 sentences on what was decided, who does what and by when. \
key_moments: up to 8 of the most important moments of the whole meeting in time order, keeping their at times; title is 2-5 words, line is one short sentence.";

/// Common words of the languages most meetings are in. A small model told "the transcript's
/// language" drifts into English; told "Italian" it writes Italian.
/// ponytail: a word count, not a language detector — other languages get the generic instruction.
const LANGUAGES: [(&str, &[&str]); 7] = [
  ("Italian", &["il", "gli", "di", "che", "è", "non", "per", "sono", "ho", "ha", "abbiamo", "sto", "mi", "ti", "ci", "questo", "questa", "anche", "perché", "quindi", "allora", "però", "bene", "sì", "cosa", "poi", "già", "molto", "alle", "della", "del", "nel", "anzi", "cioè", "domani", "oggi"]),
  ("English", &["the", "and", "is", "are", "was", "to", "of", "that", "we", "this", "have", "has", "with", "what", "so", "will", "would", "can", "it's", "let's", "i'd", "okay", "you", "for", "need", "my"]),
  ("German", &["der", "die", "das", "und", "ist", "nicht", "ich", "wir", "zu", "mit", "ein", "eine", "auch", "auf", "für", "dass", "über", "sie", "also", "müssen", "haben", "sind", "den", "noch"]),
  ("French", &["les", "et", "est", "pas", "je", "nous", "vous", "des", "pour", "avec", "dans", "ce", "mais", "qui", "au", "sur", "une", "du", "c'est"]),
  ("Spanish", &["el", "los", "las", "y", "pero", "muy", "también", "hay", "yo", "esto", "eso", "porque", "usted", "nosotros"]),
  ("Portuguese", &["não", "você", "também", "os", "do", "da", "em", "uma", "um", "mas", "isso", "isto", "nós", "são", "então", "muito"]),
  ("Dutch", &["het", "een", "niet", "ik", "wij", "je", "van", "op", "voor", "met", "ook", "maar", "zijn", "wordt", "nog", "dit"]),
];

/// The language of a transcript ("mm:ss Who: text" lines) or of plain text, when its common words say it clearly.
pub(super) fn language_of(text: &str) -> Option<&'static str> {
  // The speaker labels ("You", "Others") are English in every meeting.
  let said = text.lines().map(|l| l.split_once(": ").map_or(l, |(_, t)| t)).collect::<Vec<_>>().join(" ").to_lowercase();
  let words: Vec<&str> = said.split(|c: char| !(c.is_alphabetic() || c == '\'')).filter(|w| !w.is_empty()).collect();
  let mut scores: Vec<(usize, &str)> = LANGUAGES.iter().map(|(name, common)| (words.iter().filter(|w| common.contains(w)).count(), *name)).collect();
  scores.sort_by_key(|s| std::cmp::Reverse(s.0));
  (scores[0].0 >= 2 && scores[0].0 > scores[1].0).then_some(scores[0].1)
}

pub(super) fn write_in(language: Option<&str>) -> String {
  language.map_or_else(|| "Write in the language of the transcript.".to_string(), |l| format!("Write in {l}."))
}

fn part_system(transcript: &str) -> String {
  format!("{PART_SYSTEM} {}", write_in(language_of(transcript)))
}

/// The moments whose time is one of `known`, once each: a time nobody spoke at was made up.
fn only_known(moments: &Value, known: &HashSet<String>) -> Value {
  let mut seen = HashSet::new();
  let kept: Vec<Value> = moments
    .as_array()
    .into_iter()
    .flatten()
    .filter(|m| m["at"].as_str().is_some_and(|at| known.contains(at) && seen.insert(at.to_string())))
    .cloned()
    .collect();
  Value::Array(kept)
}

fn moments(max: u32) -> Value {
  json!({
    "type": "array", "maxItems": max,
    "items": {
      "type": "object",
      "properties": { "at": { "type": "string", "pattern": "^[0-9]{2,3}:[0-9]{2}$" }, "title": { "type": "string" }, "line": { "type": "string" } },
      "required": ["at", "title", "line"]
    }
  })
}

pub static PART_SCHEMA: LazyLock<Value> =
  LazyLock::new(|| json!({ "type": "object", "properties": { "notes": { "type": "string" }, "moments": moments(4) }, "required": ["notes", "moments"] }));
pub static WHOLE_SCHEMA: LazyLock<Value> =
  LazyLock::new(|| json!({ "type": "object", "properties": { "summary": { "type": "string" }, "key_moments": moments(8) }, "required": ["summary", "key_moments"] }));

/// `llama-server` in the unpacked archive: at its root (Windows) or one folder down (macOS, Linux).
pub fn find_server(dir: &Path) -> Option<PathBuf> {
  let here = |d: &Path| ["llama-server", "llama-server.exe"].iter().map(|n| d.join(n)).find(|p| p.is_file());
  here(dir).or_else(|| std::fs::read_dir(dir).ok()?.flatten().map(|e| e.path()).filter(|p| p.is_dir()).find_map(|d| here(&d)))
}

/// The engines running now. Quitting Annoto runs no destructors, so `stop_all` stops them on exit —
/// otherwise a quit in the middle of a summary would leave one holding gigabytes until a reboot.
static RUNNING: LazyLock<Mutex<HashMap<u64, Child>>> = LazyLock::new(Mutex::default);
static NEXT_ID: AtomicU64 = AtomicU64::new(0);

fn running() -> std::sync::MutexGuard<'static, HashMap<u64, Child>> {
  RUNNING.lock().unwrap_or_else(|e| e.into_inner())
}

fn kill(mut child: Child) {
  super::leftovers::ended(child.id());
  let _ = child.kill();
  let _ = child.wait();
}

/// Stops every engine still running (on the app's exit).
pub fn stop_all() {
  let children: Vec<Child> = running().drain().map(|(_, c)| c).collect();
  children.into_iter().for_each(kill);
}

/// Where a running engine answers. `Server` owns the process; this is only its address.
#[derive(Clone, Debug)]
pub(super) struct Endpoint {
  id: u64,
  pub(super) base: String,
  /// Asked of every request: a web page in a browser on this computer must not reach the engine.
  pub(super) key: String,
}

#[cfg(test)]
impl Endpoint {
  /// An engine answering at `base` (a test's fake), not started here.
  pub(super) fn at(base: &str, key: &str) -> Endpoint {
    Endpoint { id: u64::MAX, base: base.into(), key: key.into() }
  }
}

/// A running engine; stopped when dropped.
pub(super) struct Server(Endpoint);

impl std::ops::Deref for Server {
  type Target = Endpoint;
  fn deref(&self) -> &Endpoint {
    &self.0
  }
}

fn track(child: Child, base: String, key: String) -> Server {
  super::leftovers::started(&child);
  let id = NEXT_ID.fetch_add(1, Ordering::Relaxed);
  running().insert(id, child);
  Server(Endpoint { id, base, key })
}

impl Endpoint {
  /// How it ended, if it already did — or that it was stopped (Annoto quitting).
  pub(super) fn exited(&self) -> Option<String> {
    match running().get_mut(&self.id) {
      None => Some("stopped".into()),
      Some(child) => child.try_wait().ok().flatten().map(|status| status.to_string()),
    }
  }
}

impl Drop for Server {
  fn drop(&mut self) {
    let child = running().remove(&self.id);
    if let Some(child) = child {
      kill(child);
    }
  }
}

/// What an engine is started for: writing text, or turning text into vectors (meaning.rs).
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) enum Job {
  Write,
  Embed,
}

/// The engine's command line: this computer only, behind `key`, without the slots page (it shows
/// what is being summarized).
fn server_args(model: &Path, port: u16, threads: usize, key: &str, job: Job) -> Vec<String> {
  let mut args = vec!["-m".to_string(), model.to_string_lossy().into_owned()];
  for arg in ["--host", "127.0.0.1", "--port", &port.to_string(), "-c", "16384", "-ngl", "99", "--threads", &threads.to_string(), "--api-key", key, "--no-slots", "--no-webui"] {
    args.push(arg.to_string());
  }
  if job == Job::Embed {
    // Sixteen texts at once, each with room for 1,024 tokens: five times as fast as one by one on a graphics chip.
    args.extend(["--embeddings", "-np", "16", "-b", "2048", "-ub", "2048"].map(String::from));
  }
  args
}

fn new_key() -> Result<String, String> {
  let mut bytes = [0u8; 16];
  getrandom::getrandom(&mut bytes).map_err(|e| e.to_string())?;
  Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

pub(super) fn start(dir: &Path, job: Job) -> Result<Server, String> {
  let missing = || "The summary engine is not installed yet".to_string();
  let bin = find_server(&dir.join("llama")).ok_or_else(missing)?;
  let model = model_in(dir).ok_or_else(missing)?;
  let port = std::net::TcpListener::bind("127.0.0.1:0").and_then(|l| l.local_addr()).map_err(|e| e.to_string())?.port();
  let threads = std::thread::available_parallelism().map(|n| (n.get() / 2).max(2)).unwrap_or(2);
  let key = new_key()?;
  let mut command = Command::new(&bin);
  command.args(server_args(&model, port, threads, &key, job)).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
  // A console program: without this, Windows opens a console window over the call each time.
  #[cfg(windows)]
  {
    use std::os::windows::process::CommandExt;
    command.creation_flags(CREATE_NO_WINDOW);
  }
  // The Linux build's libraries sit beside the server.
  if cfg!(target_os = "linux") {
    if let Some(libs) = bin.parent() {
      command.env("LD_LIBRARY_PATH", libs);
    }
  }
  let child = command.spawn().map_err(|e| format!("The summary engine did not start: {e}"))?;
  Ok(track(child, format!("http://127.0.0.1:{port}"), key))
}

#[cfg(windows)]
pub(crate) const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub(super) async fn ready(server: &Endpoint) -> Result<(), String> {
  let client = reqwest::Client::builder().timeout(Duration::from_secs(2)).build().map_err(|e| e.to_string())?;
  let deadline = Instant::now() + START_TIMEOUT;
  loop {
    if let Some(status) = server.exited() {
      return Err(format!("The summary engine stopped ({status})"));
    }
    if client.get(format!("{}/health", server.base)).send().await.is_ok_and(|r| r.status().is_success()) {
      return Ok(());
    }
    if Instant::now() > deadline {
      return Err("The summary engine did not start in time".into());
    }
    tokio::time::sleep(Duration::from_millis(250)).await;
  }
}

/// One chat completion whose answer must follow `schema`; the answer, parsed.
pub async fn complete(base: &str, key: &str, system: &str, user: &str, schema: &Value, max_tokens: u32) -> Result<Value, String> {
  complete_chat(base, key, vec![json!({ "role": "system", "content": system }), json!({ "role": "user", "content": user })], schema, max_tokens).await
}

pub(super) async fn complete_chat(base: &str, key: &str, messages: Vec<Value>, schema: &Value, max_tokens: u32) -> Result<Value, String> {
  let body = json!({
    "messages": messages,
    "temperature": 0.2,
    "max_tokens": max_tokens,
    "response_format": { "type": "json_schema", "json_schema": { "name": "meeting", "schema": schema } },
    "chat_template_kwargs": { "enable_thinking": false }
  });
  let client = reqwest::Client::builder().timeout(ANSWER_TIMEOUT).build().map_err(|e| e.to_string())?;
  let response = client
    .post(format!("{base}/v1/chat/completions"))
    .header(reqwest::header::CONTENT_TYPE, "application/json")
    .bearer_auth(key)
    .body(body.to_string())
    .send()
    .await
    .map_err(|e| format!("The summary engine did not answer: {e}"))?;
  let status = response.status();
  let text = response.text().await.map_err(|e| e.to_string())?;
  if !status.is_success() {
    return Err(format!("The summary engine said HTTP {}", status.as_u16()));
  }
  let reply: Value = serde_json::from_str(&text).map_err(|_| "The summary engine answered something that is not JSON".to_string())?;
  if reply["choices"][0]["finish_reason"] == "length" {
    return Err("The summary was cut short".into());
  }
  let content = reply["choices"][0]["message"]["content"].as_str().unwrap_or_default();
  serde_json::from_str(content).map_err(|_| "The summary engine answered something that is not JSON".to_string())
}

/// Notes and moments for one part of a meeting (lines "mm:ss Who: text").
pub async fn part(dir: &Path, transcript: &str) -> Result<Value, String> {
  let server = start(dir, Job::Write)?;
  ready(&server).await?;
  let mut value = complete(&server.base, &server.key, &part_system(transcript), transcript, &PART_SCHEMA, 800).await?;
  let said: HashSet<String> = transcript.lines().filter_map(|l| l.split_once(' ').map(|(at, _)| at.to_string())).collect();
  value["moments"] = only_known(&value["moments"], &said);
  Ok(value)
}

/// The summary and key moments of a meeting, from its parts. One part is already the summary: asking
/// again would only give the model room to make things up.
pub async fn whole(dir: &Path, parts: &[Value]) -> Result<Value, String> {
  if let [part] = parts {
    return Ok(json!({ "summary": part["notes"], "key_moments": part["moments"] }));
  }
  let known: HashSet<String> = parts.iter().flat_map(|p| p["moments"].as_array().into_iter().flatten()).filter_map(|m| m["at"].as_str().map(str::to_string)).collect();
  let text: String = parts.iter().flat_map(|p| std::iter::once(&p["notes"]).chain(p["moments"].as_array().into_iter().flatten().map(|m| &m["line"]))).filter_map(Value::as_str).collect::<Vec<_>>().join("\n");
  let system = format!("{WHOLE_SYSTEM} {}", write_in(language_of(&text)));
  let server = start(dir, Job::Write)?;
  ready(&server).await?;
  let parts = serde_json::to_string_pretty(parts).map_err(|e| e.to_string())?;
  let mut value = complete(&server.base, &server.key, &system, &parts, &WHOLE_SCHEMA, 1600).await?;
  value["key_moments"] = only_known(&value["key_moments"], &known);
  Ok(value)
}

#[cfg(test)]
pub(super) mod tests {
  use super::*;
  use std::sync::{Arc, Mutex};

  pub(in crate::listen) fn tempdir(name: &str) -> PathBuf {
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
    let dir = std::env::temp_dir().join(format!("annoto-summary-{name}-{}-{stamp}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    dir
  }

  pub(in crate::listen) type Seen = Arc<Mutex<Option<(Value, Option<String>)>>>;

  /// An OpenAI-compatible server answering `content` (ending for `finish`); keeps the last request
  /// body and its Authorization header.
  fn fake_ending(content: &str, finish: &str) -> (String, Seen) {
    let server = tiny_http::Server::http("127.0.0.1:0").unwrap();
    let port = server.server_addr().to_ip().unwrap().port();
    let seen: Seen = Arc::default();
    let log = seen.clone();
    let answer = json!({ "choices": [{ "message": { "role": "assistant", "content": content }, "finish_reason": finish }] }).to_string();
    std::thread::spawn(move || {
      for mut req in server.incoming_requests() {
        let mut body = String::new();
        let _ = req.as_reader().read_to_string(&mut body);
        let auth = req.headers().iter().find(|h| h.field.equiv("Authorization")).map(|h| h.value.to_string());
        *log.lock().unwrap() = serde_json::from_str(&body).ok().map(|b| (b, auth));
        let _ = req.respond(tiny_http::Response::from_string(answer.clone()));
      }
    });
    (format!("http://127.0.0.1:{port}"), seen)
  }

  pub(in crate::listen) fn fake(content: &str) -> (String, Seen) {
    fake_ending(content, "stop")
  }

  fn ask(base: &str) -> Result<Value, String> {
    tauri::async_runtime::block_on(complete(base, "k1", "system words", "user words", &PART_SCHEMA, 100))
  }

  #[test]
  fn the_transcripts_language_is_named() {
    assert_eq!(language_of("00:01 You: Prova, prova. Sto provando la registrazione.\n00:12 Others: Sì, ti sento bene."), Some("Italian"));
    assert_eq!(language_of("00:03 Others: Okay, let's look at the launch date.\n00:20 You: The payment flow still fails, so I'd move it a week."), Some("English"));
    assert_eq!(language_of("00:15 You: Ich schlage vor, das Projekt um einen Monat zu verschieben.\n00:30 Others: Einverstanden, Thomas schreibt die Mail."), Some("German"));
    assert_eq!(language_of(""), None);
  }

  #[test]
  fn the_prompt_names_the_language_or_falls_back_to_the_transcripts() {
    assert!(part_system("00:01 You: Sì, ti sento bene, è tutto a posto.").ends_with("Write in Italian."));
    assert!(part_system("00:01 You: Xyz.").ends_with("Write in the language of the transcript."));
  }

  #[test]
  fn moments_at_times_never_said_are_dropped_once_each() {
    let moments = json!([{ "at": "00:01", "title": "a", "line": "a" }, { "at": "00:12", "title": "b", "line": "b" }, { "at": "00:01", "title": "c", "line": "c" }]);
    let kept = only_known(&moments, &["00:01".to_string()].into());
    assert_eq!(kept, json!([{ "at": "00:01", "title": "a", "line": "a" }]));
  }

  #[test]
  fn one_part_is_the_summary_without_asking_again() {
    let part = json!({ "notes": "Testing the recording.", "moments": [{ "at": "00:01", "title": "Test", "line": "Just a test." }] });
    let whole = tauri::async_runtime::block_on(whole(&tempdir("one-part"), &[part])).unwrap();
    assert_eq!(whole, json!({ "summary": "Testing the recording.", "key_moments": [{ "at": "00:01", "title": "Test", "line": "Just a test." }] }));
  }

  #[test]
  fn the_request_carries_the_engines_key() {
    let (base, seen) = fake(r#"{"notes":"n","moments":[]}"#);
    ask(&base).unwrap();
    assert_eq!(seen.lock().unwrap().clone().unwrap().1.as_deref(), Some("Bearer k1"));
  }

  #[test]
  fn the_engine_answers_only_this_computer_with_its_key_and_shows_no_slots() {
    let args = server_args(Path::new("m.gguf"), 4321, 4, "k1", Job::Write);
    let after = |flag: &str| args.iter().position(|a| a == flag).map(|i| args[i + 1].as_str());
    assert_eq!(after("--host"), Some("127.0.0.1"));
    assert_eq!(after("--api-key"), Some("k1"));
    assert!(args.iter().any(|a| a == "--no-slots"));
  }

  #[test]
  fn an_answer_cut_short_is_an_error() {
    let (base, _) = fake_ending(r#"{"notes":"n","moments":[]}"#, "length");
    assert!(ask(&base).unwrap_err().contains("cut short"));
  }

  #[test]
  fn moment_times_may_pass_99_minutes() {
    for schema in [&*PART_SCHEMA, &*WHOLE_SCHEMA] {
      let moments = schema["properties"].as_object().unwrap().values().find(|v| v["type"] == "array").unwrap();
      assert_eq!(moments["items"]["properties"]["at"]["pattern"], "^[0-9]{2,3}:[0-9]{2}$");
    }
  }

  /// `stop_all` stops every engine of the process: tests that start one must not overlap it.
  pub(in crate::listen) static ENGINES: Mutex<()> = Mutex::new(());

  #[cfg(unix)]
  #[test]
  fn an_engine_stopped_at_quit_is_seen_as_stopped() {
    let _one = ENGINES.lock().unwrap_or_else(|e| e.into_inner());
    let server = track(Command::new("sleep").arg("30").spawn().unwrap(), String::new(), String::new());
    stop_all();
    assert!(server.exited().is_some());
  }

  #[cfg(unix)]
  #[test]
  fn quitting_stops_the_engines_still_running() {
    let _one = ENGINES.lock().unwrap_or_else(|e| e.into_inner());
    let child = Command::new("sleep").arg("30").spawn().unwrap();
    let pid = child.id() as i32;
    let server = track(child, String::new(), String::new());
    stop_all();
    // SAFETY: signal 0 only asks whether the process exists.
    assert_eq!(unsafe { libc::kill(pid, 0) }, -1, "the engine is still running");
    drop(server);
  }

  #[test]
  fn the_request_asks_for_json_with_thinking_off() {
    let (base, seen) = fake(r#"{"notes":"n","moments":[]}"#);
    ask(&base).unwrap();
    let body = seen.lock().unwrap().clone().unwrap().0;
    assert_eq!(body["response_format"]["type"], "json_schema");
    assert_eq!(body["chat_template_kwargs"]["enable_thinking"], false);
    assert_eq!(body["messages"][0]["content"], "system words");
    assert_eq!(body["messages"][1]["content"], "user words");
  }

  #[test]
  fn the_answer_is_the_parsed_json() {
    let (base, _) = fake(r#"{"notes":"The release moves to Friday.","moments":[{"at":"03:36","title":"Release","line":"Moved to Friday."}]}"#);
    let value = ask(&base).unwrap();
    assert_eq!(value["moments"][0]["at"], "03:36");
  }

  #[test]
  fn nonsense_is_an_error() {
    let (base, _) = fake("Sure! Here is your summary");
    assert!(ask(&base).unwrap_err().contains("not JSON"));
  }

  #[test]
  fn a_missing_engine_is_an_error_not_a_hang() {
    let dir = tempdir("missing");
    let err = tauri::async_runtime::block_on(part(&dir, "00:01 You: Hi.")).unwrap_err();
    assert_eq!(err, "The summary engine is not installed yet");
  }

  #[test]
  fn the_server_is_found_in_the_unpacked_archive() {
    let nested = tempdir("nested");
    std::fs::create_dir_all(nested.join("llama/llama-b1")).unwrap();
    std::fs::write(nested.join("llama/llama-b1/llama-server"), b"").unwrap();
    assert_eq!(find_server(&nested.join("llama")), Some(nested.join("llama/llama-b1/llama-server")));
    let flat = tempdir("flat");
    std::fs::create_dir_all(flat.join("llama")).unwrap();
    std::fs::write(flat.join("llama/llama-server.exe"), b"").unwrap();
    assert_eq!(find_server(&flat.join("llama")), Some(flat.join("llama/llama-server.exe")));
    assert_eq!(find_server(&tempdir("none")), None);
  }

  #[test]
  fn an_italian_part_becomes_notes_and_moments() {
    let _one = ENGINES.lock().unwrap_or_else(|e| e.into_inner());
    let Some(dir) = std::env::var_os("ANNOTO_TEST_LLM").map(PathBuf::from) else {
      eprintln!("skipped: set ANNOTO_TEST_LLM to a folder with llama/ and the model");
      return;
    };
    let transcript = "00:52 Others: Il rilascio 2.4.0 su Android ha aumentato i crash, perdiamo il diciotto per cento degli ordini.\n\
      02:31 Others: Possiamo aspettare il fornitore due settimane o tornare all'SDK quattro con un hotfix.\n\
      03:27 You: Facciamo il rollback, il diciotto per cento per due settimane non ce lo possiamo permettere.\n\
      03:36 Others: Deciso: hotfix 2.4.1 entro giovedì, lo segue Luca.";
    let value = tauri::async_runtime::block_on(part(&dir, transcript)).unwrap();
    assert_eq!(language_of(value["notes"].as_str().unwrap_or_default()), Some("Italian"), "{value}");
    let moments = value["moments"].as_array().unwrap();
    assert!(!moments.is_empty() && moments.iter().all(|m| m["at"].as_str().is_some_and(|t| transcript.contains(&format!("{t} ")))), "{value}");
  }

  #[test]
  fn a_short_english_part_stays_english_and_invents_nothing() {
    let _one = ENGINES.lock().unwrap_or_else(|e| e.into_inner());
    let Some(dir) = std::env::var_os("ANNOTO_TEST_LLM").map(PathBuf::from) else {
      eprintln!("skipped: set ANNOTO_TEST_LLM to a folder with llama/ and the model");
      return;
    };
    let transcript = "00:03 Others: Okay, let's look at the launch date.\n00:20 You: The payment flow still fails on Safari, so I'd move it a week.\n00:41 Others: Agreed, new date is the 14th, Maria will tell marketing.";
    let value = tauri::async_runtime::block_on(part(&dir, transcript)).unwrap();
    assert_eq!(language_of(value["notes"].as_str().unwrap_or_default()), Some("English"), "{value}");
    assert!(value["moments"].as_array().unwrap().iter().all(|m| m["at"].as_str().is_some_and(|t| transcript.contains(&format!("{t} ")))), "{value}");
  }
}
