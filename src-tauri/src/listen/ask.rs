//! Ask your notes (docs/ask.md): a question answered by the summary engine on this computer from the
//! notes the window found for it in its search index. The finding is the window's; this writes the
//! answer and says which of those notes it used.

use std::sync::LazyLock;

use serde_json::{json, Value};

use super::summary::{complete, Endpoint};

/// One note the window found for the question: its heading line (title, type, date) and the parts of
/// its text that match.
#[derive(Debug, serde::Deserialize)]
pub struct Source {
  pub title: String,
  pub text: String,
}

/// The answer, and the notes it came from as indexes into the ones asked with.
#[derive(Debug, PartialEq, serde::Serialize)]
pub struct Answer {
  pub text: String,
  pub sources: Vec<usize>,
}

/// The prompt stays well inside the engine's 16k context, and short enough to read on the processor
/// alone in seconds rather than minutes.
const MAX_QUESTION: usize = 500;
const MAX_NOTES: usize = 8;
const MAX_NOTE: usize = 1500;

const ASK_SYSTEM: &str = "You answer a person's question from their own notes. Each note is in a <note> tag with its number n and its title; the question is in <question>. \
Use only what the notes say, never other knowledge, and never invent names, dates or numbers. \
Answer in the language of the question, in at most four short sentences, or as a short list of \"- \" lines when the answer is several things. \
If the notes don't answer the question, say so in one sentence and list no sources. \
In \"sources\", list the n of every note the answer comes from.";

static ASK_SCHEMA: LazyLock<Value> = LazyLock::new(|| {
  json!({ "type": "object", "properties": { "answer": { "type": "string" }, "sources": { "type": "array", "items": { "type": "integer" }, "maxItems": MAX_NOTES } }, "required": ["answer", "sources"] })
});

fn cut(text: &str, max: usize) -> &str {
  text.char_indices().nth(max).map_or(text, |(at, _)| &text[..at])
}

fn user_message(question: &str, notes: &[Source], today: &str) -> String {
  let notes: String = notes.iter().take(MAX_NOTES).enumerate().map(|(i, n)| format!("<note n=\"{}\" title=\"{}\">\n{}\n</note>\n", i + 1, n.title.replace('"', "'"), cut(n.text.trim(), MAX_NOTE))).collect();
  format!("Today is {today}.\n{notes}<question>{}</question>", cut(question.trim(), MAX_QUESTION))
}

/// The note numbers the answer names, as indexes into `count` notes: each once, unknown ones dropped.
fn known_sources(sources: &Value, count: usize) -> Vec<usize> {
  let mut seen = Vec::new();
  for n in sources.as_array().into_iter().flatten().filter_map(Value::as_u64) {
    let i = n as usize;
    if (1..=count.min(MAX_NOTES)).contains(&i) && !seen.contains(&(i - 1)) {
      seen.push(i - 1);
    }
  }
  seen
}

/// `question` answered from `notes`; `today` (YYYY-MM-DD) lets "this week" mean something.
pub(super) async fn ask(engine: &Endpoint, question: &str, notes: &[Source], today: &str) -> Result<Answer, String> {
  if question.trim().is_empty() {
    return Err("Type a question first".into());
  }
  if notes.is_empty() {
    return Err("No notes to answer from".into());
  }
  let answer = complete(&engine.base, &engine.key, ASK_SYSTEM, &user_message(question, notes, today), &ASK_SCHEMA, 700).await?;
  let text = answer["answer"].as_str().unwrap_or_default().trim().to_string();
  if text.is_empty() {
    return Err("The answer came back empty".into());
  }
  Ok(Answer { text, sources: known_sources(&answer["sources"], notes.len()) })
}

#[cfg(test)]
mod tests {
  use super::super::summary::tests::fake;
  use super::*;

  fn note(title: &str, text: &str) -> Source {
    Source { title: title.into(), text: text.into() }
  }

  fn ask_at(base: &str, question: &str, notes: &[Source]) -> Result<Answer, String> {
    tauri::async_runtime::block_on(ask(&Endpoint::at(base, "k1"), question, notes, "2026-12-05"))
  }

  #[test]
  fn the_question_goes_with_the_numbered_notes_and_today() {
    let (base, seen) = fake(r#"{"answer":"Ines owns the budget.","sources":[2]}"#);
    let notes = [note("Offsite (Page)", "Two days in spring."), note("Budget call (Meeting, 2026-12-03)", "Ines owns the \"budget\".")];
    let answer = ask_at(&base, " Who owns the budget? ", &notes).unwrap();
    assert_eq!(answer, Answer { text: "Ines owns the budget.".into(), sources: vec![1] });
    let body = seen.lock().unwrap().clone().unwrap().0;
    let user = body["messages"][1]["content"].as_str().unwrap().to_string();
    assert!(user.starts_with("Today is 2026-12-05.\n<note n=\"1\" title=\"Offsite (Page)\">\nTwo days in spring.\n</note>"), "{user}");
    assert!(user.contains("<note n=\"2\" title=\"Budget call (Meeting, 2026-12-03)\">"), "{user}");
    assert!(user.ends_with("<question>Who owns the budget?</question>"), "{user}");
    assert_eq!(body["response_format"]["json_schema"]["schema"]["required"], json!(["answer", "sources"]));
  }

  #[test]
  fn sources_the_notes_never_had_are_dropped_once_each() {
    assert_eq!(known_sources(&json!([3, 1, 3, 0, 9, -1, "2"]), 3), vec![2, 0]);
    assert_eq!(known_sources(&json!(null), 3), Vec::<usize>::new());
  }

  #[test]
  fn long_notes_and_questions_are_cut_on_a_character() {
    let long = "è".repeat(MAX_NOTE + 10);
    let user = user_message(&"ò".repeat(MAX_QUESTION + 5), &[note("A", &long)], "2026-12-05");
    assert!(user.contains(&format!("\n{}\n</note>", "è".repeat(MAX_NOTE))));
    assert!(user.ends_with(&format!("<question>{}</question>", "ò".repeat(MAX_QUESTION))));
  }

  #[test]
  fn an_empty_answer_or_question_is_an_error() {
    let (base, _) = fake(r#"{"answer":"  ","sources":[]}"#);
    assert!(ask_at(&base, "Who?", &[note("A", "a")]).is_err());
    assert_eq!(ask_at(&base, " ", &[note("A", "a")]), Err("Type a question first".into()));
    assert_eq!(ask_at(&base, "Who?", &[]), Err("No notes to answer from".into()));
  }
}
