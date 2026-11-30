//! Dictation quality, end to end on this computer: a voice (macOS `say`) → the speech model → the
//! tidy pass. Not a pass/fail test: it prints what came out, to read side by side when the prompt
//! or the model changes. Run with
//! `ANNOTO_TEST_MODEL=<speech dir> ANNOTO_TEST_LLM=<summary dir> cargo test --lib eval -- --ignored --nocapture`.

use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use serde_json::Value;

use super::transcribe::{Emit, Engine, Source};

/// (voice, what is said, where it goes: the text before the caret).
const CASES: &[(&str, &str, &str)] = &[
  ("Alice", "Ehm allora domani cioè ci vediamo alle tre, anzi no alle quattro, in ufficio da Noor.", ""),
  ("Alice", "Per la riunione di lunedì devo preparare le slide, il budget del trimestre e, ehm, la lista dei fornitori.", ""),
  ("Alice", "Ho sentito Tobias Quellmann, dice che il preventivo di Annoto è ok ma vuole lo sconto del dieci per cento.", ""),
  ("Alice", "Scrivimi una mail per Ines dove gli dico che il progetto è in ritardo di due settimane.", ""),
  ("Alice", "e poi tipo bisogna sentire anche il commercialista per la fattura di novembre", "Cose da fare questa settimana: chiamare la banca,"),
  ("Alice", "Il primo punto è la sicurezza, il secondo è la velocità, il terzo, ehm, è il prezzo.", ""),
  ("Samantha", "Um so I talked to Priya and uh she thinks we should move the launch to, no wait, to the twelfth of March.", ""),
  ("Samantha", "Things to buy for the trip: sunscreen, a hat, uh, a new charger and the travel adapter.", ""),
  ("Samantha", "and then we need to update the README with the new install steps", "Open items from today's review: fix the login bug,"),
  ("Samantha", "Can you summarize the last meeting and send it to the team.", ""),
];

fn dirs() -> Option<(PathBuf, PathBuf)> {
  Some((std::env::var_os("ANNOTO_TEST_MODEL")?.into(), std::env::var_os("ANNOTO_TEST_LLM")?.into()))
}

/// `text` spoken by `voice`, as the microphone would give it: 16 kHz mono, half a second of room first.
fn spoken(voice: &str, text: &str, n: usize) -> Vec<f32> {
  let dir = std::env::temp_dir().join(format!("annoto-eval-{}", std::process::id()));
  std::fs::create_dir_all(&dir).unwrap();
  let (aiff, wav) = (dir.join(format!("{n}.aiff")), dir.join(format!("{n}.wav")));
  assert!(std::process::Command::new("say").args(["-v", voice, "-o"]).arg(&aiff).arg(text).status().unwrap().success());
  assert!(std::process::Command::new("afconvert").args(["-f", "WAVE", "-d", "LEI16@16000", "-c", "1"]).arg(&aiff).arg(&wav).status().unwrap().success());
  let voice = super::audio::read_wav(&wav).unwrap();
  std::iter::repeat_n(0.0005f32, 8_000).chain(voice.into_iter().map(|s| s * 0.3)).collect()
}

fn heard(model: &std::path::Path, samples: Vec<f32>) -> String {
  let lines: Arc<Mutex<Vec<Value>>> = Arc::default();
  let sink = lines.clone();
  let emit: Emit = Arc::new(move |v| sink.lock().unwrap().push(v));
  let engine = Engine::load(model, emit).unwrap();
  engine.decode(Source::Mic, samples);
  engine.finish();
  let lines = lines.lock().unwrap();
  lines.iter().filter_map(|l| l["text"].as_str()).collect::<Vec<_>>().join(" ")
}

#[test]
#[ignore]
fn eval_dictation_quality() {
  let Some((model, llm)) = dirs() else {
    eprintln!("skipped: set ANNOTO_TEST_MODEL and ANNOTO_TEST_LLM");
    return;
  };
  for (n, (voice, said, before)) in CASES.iter().enumerate() {
    let raw = heard(&model, spoken(voice, said, n));
    let started = std::time::Instant::now();
    let names = ["Noor", "Tobias Quellmann", "Priya", "Ines"].map(String::from).to_vec();
    let context = super::tidy::TidyContext { before: before.to_string(), words: vec!["Annoto".into()], names, ..Default::default() };
    let tidy = tauri::async_runtime::block_on(async { super::tidy::tidy(super::tidy::engine(&llm).await, &raw, &context).await });
    println!("\n#{n} said : {said}\n   before: {before}\n   heard : {raw}\n   tidy  : {:?} ({:.1}s)", tidy, started.elapsed().as_secs_f32());
  }
}
