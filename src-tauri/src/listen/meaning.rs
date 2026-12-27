//! Search by meaning (docs/search-by-meaning.md): notes and questions turned into vectors by a small model on this
//! computer, and the notes closest to a question found among them. The window cuts the notes into pieces and keeps their
//! vectors in its database (src/lib/meaning/, `meaning_index`); this embeds them and does the comparing, off the
//! window's thread, reading the index through the SQL plugin's pool so nothing of it stays in memory.

use std::path::Path;
use std::sync::LazyLock;
use std::time::Duration;

use serde_json::{json, Value};
use sqlx::{AssertSqlSafe, Pool, SqlSafeStr, Sqlite};
use tauri::{AppHandle, State};
use tauri_plugin_sql::{DbInstances, DbPool};

use super::kept::Kept;
use super::model::{self, Pack};
use super::summary::{Endpoint, Job};
use super::{DictationState, ListenState, SummaryLock};

static ENGINE: Kept = Kept::new(Job::Embed);

/// The first 512 of the model's 768 numbers (it is trained to be cut there), a byte each. On the notes in
/// src/lib/meaning/eval.ts that finds what all 768 find, for a sixth of the room.
const DIMS: usize = 512;
/// A vector of length 1 has numbers up to about 0.3: times this, they fill a signed byte.
const SCALE: f32 = 400.0;
/// Past these a text and a title are cut: one slot of the engine takes 1,024 tokens (summary.rs), and in some scripts
/// each character is a token.
const MAX_CHARS: usize = 750;
const MAX_TITLE: usize = 200;
/// The window sends a note's pieces a few dozen at a time.
const MAX_PIECES: usize = 64;
const MAX_QUESTION: usize = 500;
/// Pieces of one note named in a hit: the lines Ask reads.
const PIECES_NAMED: usize = 4;
/// Notes read from the index at a time.
const PAGE: i64 = 500;
const EMBED_TIMEOUT: Duration = Duration::from_secs(120);
/// One for all requests: making it costs more than a request, and the first reading of the notes makes thousands. The
/// engine closes a connection left alone for 5 seconds: let it go first, or a search could land on a closed one.
static CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| reqwest::Client::builder().pool_idle_timeout(Duration::from_secs(1)).build().unwrap_or_default());
/// The window's database, as it opens it (src/lib/db/tauriClient.ts).
const DATABASE: &str = "sqlite:annoto.db";

/// A piece of a note: `title` says what note (title, type), `text` is the piece under its heading.
#[derive(Debug, serde::Deserialize)]
pub struct Piece {
  title: String,
  text: String,
}

/// What a text is turned into a vector for. The model was trained with these exact words before each kind.
enum Use<'a> {
  Piece(&'a Piece),
  Question(&'a str),
  /// A whole note, to find notes like it.
  Gist(&'a str),
}

fn cut(text: &str, max: usize) -> &str {
  text.char_indices().nth(max).map_or(text, |(at, _)| &text[..at])
}

fn prompt(text: &Use) -> String {
  match text {
    Use::Piece(p) => {
      let title = cut(p.title.trim(), MAX_TITLE);
      format!("title: {} | text: {}", if title.is_empty() { "none" } else { title }, cut(p.text.trim(), MAX_CHARS))
    }
    Use::Question(q) => format!("task: search result | query: {}", cut(q.trim(), MAX_QUESTION)),
    Use::Gist(g) => format!("task: sentence similarity | query: {}", cut(g.trim(), MAX_CHARS)),
  }
}

/// The first DIMS numbers, scaled to length 1 and to a signed byte each.
fn compact(numbers: &[f64]) -> Result<Vec<i8>, String> {
  let kept = numbers.get(..DIMS).ok_or("The search model answered with too few numbers")?;
  let length = kept.iter().map(|x| x * x).sum::<f64>().sqrt();
  if !length.is_normal() {
    return Err("The search model answered with an empty vector".into());
  }
  // `as i8` saturates: a rare number past the byte is kept at its end.
  Ok(kept.iter().map(|x| (x / length * f64::from(SCALE)).round() as i8).collect())
}

/// How close two compact vectors are: 1 the same, 0 unrelated.
fn closeness(a: &[u8], b: &[i8]) -> f32 {
  let dot: i32 = a.iter().zip(b).map(|(&x, &y)| i32::from(x as i8) * i32::from(y)).sum();
  dot as f32 / (SCALE * SCALE)
}

async fn embed(engine: &Endpoint, texts: &[Use<'_>]) -> Result<Vec<Vec<i8>>, String> {
  let input: Vec<String> = texts.iter().map(prompt).collect();
  let response = CLIENT
    .post(format!("{}/v1/embeddings", engine.base))
    .header(reqwest::header::CONTENT_TYPE, "application/json")
    .bearer_auth(&engine.key)
    .timeout(EMBED_TIMEOUT)
    .body(json!({ "input": input }).to_string())
    .send()
    .await
    .map_err(|e| format!("The search model did not answer: {e}"))?;
  if !response.status().is_success() {
    return Err(format!("The search model said HTTP {}", response.status().as_u16()));
  }
  let body: Value = serde_json::from_str(&response.text().await.map_err(|e| e.to_string())?).map_err(|_| "The search model answered something that is not JSON")?;
  let mut found: Vec<Option<Vec<i8>>> = vec![None; input.len()];
  for item in body["data"].as_array().into_iter().flatten() {
    let numbers: Vec<f64> = item["embedding"].as_array().into_iter().flatten().filter_map(Value::as_f64).collect();
    if let Some(slot) = item["index"].as_u64().and_then(|i| found.get_mut(i as usize)) {
      *slot = Some(compact(&numbers)?);
    }
  }
  found.into_iter().collect::<Option<_>>().ok_or_else(|| "The search model left a text out".into())
}

/// A note close to what was asked: how close its closest piece is, and which pieces those are, closest first.
#[derive(Debug, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Near {
  object_id: String,
  score: f32,
  pieces: Vec<usize>,
}

/// The note `object_id` against `question`; None when it has no pieces.
fn near(object_id: String, pieces: &[u8], question: &[i8]) -> Option<Near> {
  let mut scored: Vec<(usize, f32)> = pieces.chunks_exact(DIMS).map(|p| closeness(p, question)).enumerate().collect();
  scored.sort_by(|a, b| b.1.total_cmp(&a.1));
  let score = scored.first()?.1;
  Some(Near { object_id, score, pieces: scored.into_iter().take(PIECES_NAMED).map(|(i, _)| i).collect() })
}

fn closest(mut found: Vec<Near>, limit: usize) -> Vec<Near> {
  found.sort_by(|a, b| b.score.total_cmp(&a.score));
  found.truncate(limit);
  found
}

/// Every note in the index, a page at a time: `each` gets its id and the vectors in `column`.
async fn scan(pool: &Pool<Sqlite>, column: &'static str, mut each: impl FnMut(String, Vec<u8>)) -> Result<(), String> {
  // Safe: the only part that is not fixed is `column`, a name written in this file.
  let sql = AssertSqlSafe(format!("SELECT rowid, object_id, {column} FROM meaning_index WHERE rowid > ? ORDER BY rowid LIMIT ?")).into_sql_str();
  let mut last = i64::MIN;
  loop {
    let page: Vec<(i64, String, Vec<u8>)> = sqlx::query_as(sql.clone()).bind(last).bind(PAGE).fetch_all(pool).await.map_err(|e| e.to_string())?;
    let Some(end) = page.last().map(|row| row.0) else { return Ok(()) };
    last = end;
    page.into_iter().for_each(|(_, id, vectors)| each(id, vectors));
  }
}

async fn nearest(pool: &Pool<Sqlite>, question: &[i8], limit: usize) -> Result<Vec<Near>, String> {
  let mut found = Vec::new();
  scan(pool, "pieces", |id, vectors| found.extend(near(id, &vectors, question))).await?;
  Ok(closest(found, limit))
}

/// The notes most like `object_id` as wholes. What every note shares (they are all notes, half of them days) is taken
/// out first, or it outweighs what they are about.
async fn alike(pool: &Pool<Sqlite>, object_id: &str, limit: usize) -> Result<Vec<Near>, String> {
  let mut notes: Vec<(String, Vec<f32>)> = Vec::new();
  scan(pool, "gist", |id, v| notes.push((id, v.iter().map(|&x| f32::from(x as i8)).collect()))).await?;
  let count = notes.len() as f32;
  let mut middle = vec![0f32; DIMS];
  for (_, v) in &notes {
    middle.iter_mut().zip(v).for_each(|(m, x)| *m += x / count);
  }
  let apart = |v: &[f32]| -> Vec<f32> { v.iter().zip(&middle).map(|(x, m)| x - m).collect() };
  let length = |v: &[f32]| v.iter().map(|x| x * x).sum::<f32>().sqrt().max(f32::EPSILON);
  let Some(own) = notes.iter().find(|(id, _)| id == object_id).map(|(_, v)| apart(v)) else { return Ok(Vec::new()) };
  let own_length = length(&own);
  let others = notes.iter().filter(|(id, _)| id != object_id).map(|(id, v)| {
    let v = apart(v);
    let dot: f32 = v.iter().zip(&own).map(|(a, b)| a * b).sum();
    Near { object_id: id.clone(), score: dot / (own_length * length(&v)), pieces: Vec::new() }
  });
  Ok(closest(others.collect(), limit))
}

async fn pool(databases: &DbInstances) -> Result<Pool<Sqlite>, String> {
  match databases.0.read().await.get(DATABASE) {
    Some(DbPool::Sqlite(pool)) => Ok(pool.clone()),
    _ => Err("The notes are not open yet".into()),
  }
}

fn installed(app: &AppHandle) -> Result<std::path::PathBuf, String> {
  let dir = Pack::Meaning.dir(app)?;
  if Pack::Meaning.is_ready(&dir) { Ok(dir) } else { Err("Search by meaning is not set up".into()) }
}

async fn engine(dir: &Path) -> Result<Endpoint, String> {
  ENGINE.engine(dir).await
}

/// Stops the engine: a meeting summary is about to need the memory. The next search starts it again.
pub fn cool() {
  ENGINE.cool();
}

/// The model's download and size, for the window.
#[tauri::command]
pub fn meaning_model(app: AppHandle) -> Value {
  model::meaning_json(&app)
}

/// **Download**, or **Resume** after a stop.
#[tauri::command]
pub fn meaning_download(app: AppHandle) -> Result<(), String> {
  model::start_meaning(&app)
}

#[tauri::command]
pub async fn meaning_stop(app: AppHandle) -> Result<(), String> {
  model::stop_meaning(&app).await
}

/// **Remove**: the model leaves the disk. The window clears its index.
#[tauri::command]
pub async fn meaning_remove(app: AppHandle) -> Result<(), String> {
  cool();
  model::remove_meaning(&app).await
}

/// A note's vectors as hex, which is what the window can store: its pieces', one after the other, and its gist's.
#[derive(Debug, PartialEq, serde::Serialize)]
pub struct Vectors {
  pieces: String,
  gist: String,
}

fn hex(vectors: &[Vec<i8>]) -> String {
  vectors.iter().flatten().map(|b| format!("{:02x}", *b as u8)).collect()
}

/// Vectors for some of a note's pieces, and for its gist when it goes with them. Only while nothing else needs the
/// computer: a recording, a dictation or the writing model at work means "not now", and the window tries again later.
#[tauri::command]
pub async fn meaning_embed(
  app: AppHandle,
  lock: State<'_, SummaryLock>,
  listen: State<'_, ListenState>,
  dictation: State<'_, DictationState>,
  pieces: Vec<Piece>,
  gist: Option<String>,
) -> Result<Vectors, String> {
  let busy = || lock.0.try_lock().is_err() || listen.is_recording() || dictation.is_running();
  if busy() {
    return Err("busy".into());
  }
  if pieces.len() > MAX_PIECES {
    return Err(format!("At most {MAX_PIECES} pieces at a time"));
  }
  let texts: Vec<Use> = pieces.iter().map(Use::Piece).chain(gist.as_deref().map(Use::Gist)).collect();
  let found = match engine(&installed(&app)?).await {
    Ok(engine) => embed(&engine, &texts).await,
    Err(e) => Err(e),
  };
  // A summary that started meanwhile stopped the engine (`cool`): that is "not now" too, not a note it can't read.
  let mut vectors = found.map_err(|e| if busy() { "busy".into() } else { e })?;
  let gist = vectors.split_off(pieces.len());
  Ok(Vectors { pieces: hex(&vectors), gist: hex(&gist) })
}

/// The notes closest to `question`, closest first. A person waits on it, so it does not wait its turn.
#[tauri::command]
pub async fn meaning_search(app: AppHandle, databases: State<'_, DbInstances>, question: String, limit: usize) -> Result<Vec<Near>, String> {
  let endpoint = engine(&installed(&app)?).await?;
  let asked = embed(&endpoint, &[Use::Question(&question)]).await?.remove(0);
  nearest(&pool(&databases).await?, &asked, limit).await
}

/// The notes most like one of them, from the index alone: no engine runs.
#[tauri::command]
pub async fn meaning_alike(app: AppHandle, databases: State<'_, DbInstances>, object_id: String, limit: usize) -> Result<Vec<Near>, String> {
  installed(&app)?;
  alike(&pool(&databases).await?, &object_id, limit).await
}

#[cfg(test)]
mod tests {
  use super::super::summary::tests::ENGINES;
  use super::*;
  use std::sync::{Arc, Mutex};
  use tauri::async_runtime::block_on;

  fn piece(title: &str, text: &str) -> Piece {
    Piece { title: title.into(), text: text.into() }
  }

  /// Answers each text with a vector whose first number is how many `e` it has, last text first.
  fn fake(numbers: usize) -> (Endpoint, Arc<Mutex<Vec<Value>>>) {
    let server = tiny_http::Server::http("127.0.0.1:0").unwrap();
    let port = server.server_addr().to_ip().unwrap().port();
    let seen: Arc<Mutex<Vec<Value>>> = Arc::default();
    let log = seen.clone();
    std::thread::spawn(move || {
      for mut req in server.incoming_requests() {
        let mut body = String::new();
        let _ = req.as_reader().read_to_string(&mut body);
        let body: Value = serde_json::from_str(&body).unwrap();
        let data: Vec<Value> = body["input"].as_array().unwrap().iter().enumerate().rev().map(|(index, text)| {
          let mut v = vec![1.0; numbers];
          v[0] = text.as_str().unwrap().matches('e').count() as f64;
          json!({ "index": index, "embedding": v })
        }).collect();
        log.lock().unwrap().push(body);
        let _ = req.respond(tiny_http::Response::from_string(json!({ "data": data }).to_string()));
      }
    });
    (Endpoint::at(&format!("http://127.0.0.1:{port}"), "k1"), seen)
  }

  async fn index(rows: &[(&str, &[&[f64]])]) -> Pool<Sqlite> {
    // One connection: each connection to `:memory:` is a database of its own.
    let pool = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
    sqlx::query("CREATE TABLE meaning_index (object_id TEXT PRIMARY KEY, stamp TEXT, gist BLOB, pieces BLOB)").execute(&pool).await.unwrap();
    for (id, pieces) in rows {
      let vectors: Vec<Vec<i8>> = pieces.iter().map(|p| compact(&long(p)).unwrap()).collect();
      // As the window stores them: hex, through SQLite's unhex.
      sqlx::query("INSERT INTO meaning_index VALUES (?, '', unhex(?), unhex(?))").bind(id).bind(hex(&vectors[..vectors.len().min(1)])).bind(hex(&vectors)).execute(&pool).await.unwrap();
    }
    pool
  }

  /// `start` followed by zeros, as long as the model's vectors are.
  fn long(start: &[f64]) -> Vec<f64> {
    let mut v = start.to_vec();
    v.resize(768, 0.0);
    v
  }

  #[test]
  fn each_kind_of_text_goes_with_the_words_the_model_was_trained_with() {
    assert_eq!(prompt(&Use::Piece(&piece("Budget call (Meeting)", " Offsite\nMaya books it. "))), "title: Budget call (Meeting) | text: Offsite\nMaya books it.");
    assert_eq!(prompt(&Use::Piece(&piece(" ", "x"))), "title: none | text: x");
    assert_eq!(prompt(&Use::Question("retreat? ")), "task: search result | query: retreat?");
    assert_eq!(prompt(&Use::Gist("Budget call\nThe offsite")), "task: sentence similarity | query: Budget call\nThe offsite");
    assert!(prompt(&Use::Piece(&piece(&"è".repeat(999), &"字".repeat(5000)))).chars().count() < 1000);
  }

  #[test]
  fn vectors_come_back_in_the_order_the_texts_went() {
    let (engine, seen) = fake(768);
    let vectors = block_on(embed(&engine, &[Use::Question("zzz"), Use::Question("eeeeeeee")])).unwrap();
    assert!(vectors[0][0] < vectors[1][0], "{:?} {:?}", &vectors[0][..2], &vectors[1][..2]);
    assert!(vectors.iter().all(|v| v.len() == DIMS));
    assert_eq!(seen.lock().unwrap()[0]["input"][0], "task: search result | query: zzz");
  }

  #[test]
  fn a_model_with_too_few_numbers_or_none_is_an_error() {
    let (engine, _) = fake(8);
    assert!(block_on(embed(&engine, &[Use::Question("x")])).unwrap_err().contains("too few"));
    assert!(compact(&long(&[])).unwrap_err().contains("empty"));
  }

  #[test]
  fn a_vector_is_as_close_to_itself_as_a_byte_each_allows() {
    let v: Vec<f64> = (0..768).map(|i| f64::from(i * 37 % 101) - 50.0).collect();
    let small = compact(&v).unwrap();
    let bytes: Vec<u8> = small.iter().map(|x| *x as u8).collect();
    assert!((closeness(&bytes, &small) - 1.0).abs() < 0.01, "{}", closeness(&bytes, &small));
  }

  #[test]
  fn the_closest_notes_come_first_with_their_closest_pieces() {
    block_on(async {
      let (a, b): (&[f64], &[f64]) = (&[0.3, 1.0, 0.2, 0.1], &[0.0, 0.1, 1.0, 0.3]);
      let pool = index(&[("far", &[b]), ("near", &[b, a]), ("none", &[])]).await;
      let found = nearest(&pool, &compact(&long(a)).unwrap(), 5).await.unwrap();
      assert_eq!(found.iter().map(|n| n.object_id.as_str()).collect::<Vec<_>>(), ["near", "far"]);
      assert_eq!(found[0].pieces, [1, 0]);
      assert_eq!(nearest(&pool, &compact(&long(a)).unwrap(), 1).await.unwrap().len(), 1);
    });
  }

  #[test]
  fn every_page_of_the_index_is_read() {
    block_on(async {
      let pool = index(&[]).await;
      let v = hex(&[compact(&long(&[1.0])).unwrap()]);
      for i in 0..=PAGE {
        sqlx::query("INSERT INTO meaning_index VALUES (?, '', unhex(?), unhex(?))").bind(i.to_string()).bind(&v).bind(&v).execute(&pool).await.unwrap();
      }
      let mut seen = 0;
      scan(&pool, "gist", |_, _| seen += 1).await.unwrap();
      assert_eq!(seen, PAGE + 1);
    });
  }

  #[test]
  fn notes_alike_are_compared_without_what_all_notes_share() {
    block_on(async {
      // All share a large first number; `b` differs from it the way `a` does.
      let pool = index(&[("a", &[&[5.0, 1.0, 0.0]]), ("b", &[&[5.0, 0.8, 0.1]]), ("c", &[&[5.0, -1.0, 0.2]]), ("d", &[&[5.0, -0.8, -0.3]])]).await;
      let found = alike(&pool, "a", 3).await.unwrap();
      assert_eq!(found[0].object_id, "b");
      assert!(found[0].score > 0.5 && found[1].score < 0.0, "{found:?}");
      assert_eq!(alike(&pool, "gone", 3).await.unwrap(), []);
    });
  }

  /// With the real model: `ANNOTO_TEST_EMBED` is a folder with `llama/` and the model.
  #[test]
  fn the_same_thing_said_in_other_words_or_another_language_is_closer() {
    let _one = ENGINES.lock().unwrap_or_else(|e| e.into_inner());
    let Some(dir) = std::env::var_os("ANNOTO_TEST_EMBED").map(std::path::PathBuf::from) else {
      eprintln!("skipped: set ANNOTO_TEST_EMBED to a folder with llama/ and the model");
      return;
    };
    let notes = [piece("Budget call (Meeting)", "The offsite budget is €5,400."), piece("Casa (Page)", "La caldaia perde acqua."), piece("Reading (Page)", "Canals were built by hand.")];
    block_on(async {
      let engine = engine(&dir).await.unwrap();
      let pieces: Vec<Vec<u8>> = embed(&engine, &notes.iter().map(Use::Piece).collect::<Vec<_>>()).await.unwrap().iter().map(|v| v.iter().map(|x| *x as u8).collect()).collect();
      for (question, right) in [("how much can we spend on the team retreat", 0), ("Quanto possiamo spendere per il ritiro?", 0), ("broken boiler", 1)] {
        let asked = embed(&engine, &[Use::Question(question)]).await.unwrap().remove(0);
        let scores: Vec<f32> = pieces.iter().map(|p| closeness(p, &asked)).collect();
        assert!(scores.iter().enumerate().all(|(i, s)| i == right || *s < scores[right]), "{question}: {scores:?}");
      }
    });
    cool();
  }
}
