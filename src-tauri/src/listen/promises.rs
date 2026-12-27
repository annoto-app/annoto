//! Promises in a note (docs/home.md#promises-from-your-notes): what the person promised someone, and what
//! someone promised them, found by the summary engine on this computer. The window turns them into rows of
//! the Home; nothing becomes a to-do until the person says so.

use std::sync::LazyLock;

use serde_json::{json, Value};

use super::language::{language_of, write_in};
use super::summary::{complete, Endpoint};

/// Where the note came from, so "Friday" means a day and "Sara" a person.
#[derive(Debug, Default, serde::Deserialize)]
pub struct PromiseContext {
  pub title: String,
  /// The note's day, YYYY-MM-DD.
  pub day: String,
  /// The people the note is with (its Person notes), as named in Annoto.
  #[serde(default)]
  pub people: Vec<String>,
}

/// One promise: `mine` = the person owes `who`; `theirs` = `who` owes the person.
#[derive(Debug, PartialEq, serde::Serialize)]
pub struct Promise {
  pub direction: &'static str,
  pub who: String,
  pub what: String,
  pub due: Option<String>,
  /// The note's own words for it, only when they really are in the note.
  pub quote: Option<String>,
}

const MAX_TEXT: usize = 6000;
const MAX_PEOPLE: usize = 12;
const MAX_PROMISES: usize = 8;
const MAX_WHAT: usize = 120;
const MAX_WHO: usize = 80;
const MAX_QUOTE: usize = 280;

const PROMISES_SYSTEM: &str = "You read one note from a person's notes: a meeting summary, a daily note or a dictation. 'You' or 'I' in it is the person. \
Find the clear commitments between the person and someone named: \
direction \"mine\" when the person promised to do something for someone (\"I'll send Sara the draft\", \"You will call Marco\"); \
direction \"theirs\" when someone promised the person something or the person is waiting on them (\"Marco will send the quote\", \"waiting for Ines's answer\"). \
who: the other person, by the name the note uses. what: one action-first sentence of at most 12 words, without the other person's name when it is \"mine\" (\"Send the budget draft\"). \
due: YYYY-MM-DD when the note gives a day or a deadline, worked out from the note's day; otherwise an empty string. \
quote: the words of the note that say it, copied exactly. \
Skip plans without an owner, decisions, tasks for everyone or for a team, and anything the note does not say. Never invent names or dates. When there are none, return an empty list.";

static PROMISES_SCHEMA: LazyLock<Value> = LazyLock::new(|| {
  let promise = json!({
    "type": "object",
    "properties": {
      "direction": { "type": "string", "enum": ["mine", "theirs"] },
      "who": { "type": "string" },
      "what": { "type": "string" },
      "due": { "type": "string" },
      "quote": { "type": "string" }
    },
    "required": ["direction", "who", "what", "due", "quote"]
  });
  json!({ "type": "object", "properties": { "promises": { "type": "array", "items": promise, "maxItems": MAX_PROMISES } }, "required": ["promises"] })
});

fn cut(text: &str, max: usize) -> &str {
  text.char_indices().nth(max).map_or(text, |(at, _)| &text[..at])
}

/// Year, month and day of a YYYY-MM-DD day that is on the calendar.
fn ymd(day: &str) -> Option<(i32, usize, i32)> {
  let b = day.as_bytes();
  let shape = b.len() == 10 && b[4] == b'-' && b[7] == b'-' && b.iter().enumerate().all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit());
  if !shape {
    return None;
  }
  let (y, m, d): (i32, usize, i32) = (day[..4].parse().ok()?, day[5..7].parse().ok()?, day[8..].parse().ok()?);
  let leap = (y % 4 == 0 && y % 100 != 0) || y % 400 == 0;
  let days = [31, if leap { 29 } else { 28 }, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  ((1..=12).contains(&m) && (1..=days[m - 1]).contains(&d)).then_some((y, m, d))
}

/// The weekday of a YYYY-MM-DD day (Sakamoto's method), so the model can count to "Friday".
fn weekday(day: &str) -> Option<&'static str> {
  const T: [i32; 12] = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4];
  let (y, m, d) = ymd(day)?;
  let y = if m < 3 { y - 1 } else { y };
  let n = (y + y / 4 - y / 100 + y / 400 + T[m - 1] + d).rem_euclid(7);
  Some(["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][n as usize])
}

fn user_message(text: &str, context: &PromiseContext) -> String {
  let day = match weekday(&context.day) {
    Some(w) => format!("{w} {}", context.day),
    None => "an unknown day".into(),
  };
  let people: Vec<&str> = context.people.iter().map(|p| p.trim()).filter(|p| !p.is_empty()).take(MAX_PEOPLE).collect();
  let with = if people.is_empty() { String::new() } else { format!("\nPeople in it: {}.", people.join(", ")) };
  format!("The note \"{}\", written on {day}.{with}\n<note>\n{}\n</note>", context.title.trim().replace('"', "'"), cut(text.trim(), MAX_TEXT))
}

/// Lowercase words, so a quote matches the note whatever its spacing or case.
fn squashed(s: &str) -> String {
  s.split_whitespace().collect::<Vec<_>>().join(" ").to_lowercase()
}

/// The promises the model gave that hold up: someone named who is not the person, something to do, a real
/// day or none, and a quote only when the note has it. At most MAX_PROMISES, the same one once.
fn checked(answer: &Value, text: &str) -> Vec<Promise> {
  let note = squashed(text);
  let mut out: Vec<Promise> = Vec::new();
  for p in answer["promises"].as_array().into_iter().flatten() {
    let field = |k: &str| p[k].as_str().unwrap_or_default().trim();
    let direction = match field("direction") {
      "mine" => "mine",
      "theirs" => "theirs",
      _ => continue,
    };
    let (who, what) = (cut(field("who"), MAX_WHO).to_string(), cut(field("what"), MAX_WHAT).to_string());
    let nobody = matches!(who.to_lowercase().as_str(), "" | "you" | "i" | "me" | "io" | "everyone" | "everybody" | "team" | "the team");
    if nobody || what.is_empty() || out.iter().any(|o| o.who == who && o.what == what) {
      continue;
    }
    let due = Some(field("due")).filter(|d| ymd(d).is_some()).map(str::to_string);
    let quote = Some(cut(field("quote"), MAX_QUOTE)).filter(|q| !q.is_empty() && note.contains(&squashed(q))).map(str::to_string);
    out.push(Promise { direction, who, what, due, quote });
    if out.len() == MAX_PROMISES {
      break;
    }
  }
  out
}

/// The promises in `text`, a note described by `context`.
pub(super) async fn find(engine: &Endpoint, text: &str, context: &PromiseContext) -> Result<Vec<Promise>, String> {
  if text.trim().is_empty() {
    return Err("The note is empty".into());
  }
  let system = format!("{PROMISES_SYSTEM} {}", write_in(language_of(text)));
  let answer = complete(&engine.base, &engine.key, &system, &user_message(text, context), &PROMISES_SCHEMA, 900).await?;
  Ok(checked(&answer, text))
}

#[cfg(test)]
mod tests {
  use super::super::summary::tests::fake;
  use super::*;

  fn context() -> PromiseContext {
    PromiseContext { title: "Budget call".into(), day: "2026-12-03".into(), people: vec!["Sara Lindqvist".into(), " ".into(), "Marco Bellini".into()] }
  }

  fn find_at(base: &str, text: &str) -> Result<Vec<Promise>, String> {
    tauri::async_runtime::block_on(find(&Endpoint::at(base, "k1"), text, &context()))
  }

  const NOTE: &str = "You will send Sara the  budget draft by Friday.\nMarco will send the venue quote.";

  #[test]
  fn the_note_goes_with_its_day_weekday_and_people() {
    let (base, seen) = fake(r#"{"promises":[]}"#);
    assert_eq!(find_at(&base, NOTE).unwrap(), vec![]);
    let body = seen.lock().unwrap().clone().unwrap().0;
    let user = body["messages"][1]["content"].as_str().unwrap().to_string();
    assert!(user.starts_with("The note \"Budget call\", written on Thursday 2026-12-03.\nPeople in it: Sara Lindqvist, Marco Bellini.\n<note>\nYou will send"), "{user}");
    assert!(body["messages"][0]["content"].as_str().unwrap().contains("Write in English."), "{body}");
    assert_eq!(body["response_format"]["json_schema"]["schema"]["required"], json!(["promises"]));
  }

  #[test]
  fn promises_that_hold_up_come_back_checked() {
    let answer = r#"{"promises":[
      {"direction":"mine","who":"Sara","what":"Send the budget draft","due":"2026-12-05","quote":"send Sara the budget draft"},
      {"direction":"theirs","who":"Marco","what":"Send the venue quote","due":"friday","quote":"Marco promised it yesterday"},
      {"direction":"mine","who":"You","what":"Think about it","due":"","quote":""},
      {"direction":"later","who":"Ines","what":"Call","due":"","quote":""},
      {"direction":"mine","who":"Sara","what":"Send the budget draft","due":"2026-12-05","quote":""},
      {"direction":"mine","who":"Noor","what":"  ","due":"","quote":""},
      {"direction":"theirs","who":"Priya","what":"Review the plan","due":"2026-02-30","quote":""}
    ]}"#;
    let (base, _) = fake(answer);
    let found = find_at(&base, NOTE).unwrap();
    assert_eq!(found, vec![
      Promise { direction: "mine", who: "Sara".into(), what: "Send the budget draft".into(), due: Some("2026-12-05".into()), quote: Some("send Sara the budget draft".into()) },
      Promise { direction: "theirs", who: "Marco".into(), what: "Send the venue quote".into(), due: None, quote: None },
      Promise { direction: "theirs", who: "Priya".into(), what: "Review the plan".into(), due: None, quote: None },
    ]);
  }

  #[test]
  fn at_most_eight_and_long_fields_are_cut_on_a_character() {
    let one = |i: usize| json!({ "direction": "mine", "who": format!("P{i}"), "what": "è".repeat(MAX_WHAT + 5), "due": "", "quote": "" });
    let answer = json!({ "promises": (0..12).map(one).collect::<Vec<_>>() });
    let found = checked(&answer, "text");
    assert_eq!(found.len(), MAX_PROMISES);
    assert_eq!(found[0].what, "è".repeat(MAX_WHAT));
  }

  #[test]
  fn weekdays_are_counted_from_the_day() {
    assert_eq!(weekday("2026-12-05"), Some("Saturday"));
    assert_eq!(weekday("2024-02-29"), Some("Thursday"));
    assert_eq!(weekday("2026-13-01"), None);
    assert_eq!(weekday("2026-02-29"), None);
    assert_eq!(weekday("Dec 5"), None);
  }

  #[test]
  fn an_empty_note_is_an_error_without_asking() {
    assert_eq!(find_at("http://127.0.0.1:9", "  "), Err("The note is empty".into()));
  }
}
