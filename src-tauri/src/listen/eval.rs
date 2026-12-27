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

/// A fictional meeting: (speaker, what is said). "You" is the microphone, anyone else the call.
/// `[[slnc ms]]` is a pause mid-sentence, as people make when they think.
const MEETING: &[(&str, &str)] = &[
  ("Eddy", "Buongiorno a tutti. [[slnc 700]] Allora, oggi dobbiamo decidere la data di uscita della versione tre dell'app per i negozi."),
  ("You", "Sì. Prima però vorrei capire, [[slnc 900]] ehm, a che punto siamo con i pagamenti, perché la settimana scorsa avevano ancora problemi."),
  ("Flo", "I pagamenti con carta funzionano. [[slnc 600]] Il problema rimane con i buoni regalo: [[slnc 800]] circa un ordine su venti va in errore."),
  ("Eddy", "Un ordine su venti è troppo [[slnc 700]] per uscire a marzo."),
  ("You", "Sono d'accordo. Io proporrei di spostare l'uscita al ventidue aprile [[slnc 800]] e di usare le prossime due settimane [[slnc 600]] solo per sistemare i buoni regalo."),
  ("Flo", "Per me va bene. [[slnc 500]] Però dobbiamo avvisare il marketing, [[slnc 900]] perché hanno già prenotato la campagna per il quindici marzo."),
  ("Eddy", "Scrivo io a Chiara del marketing [[slnc 700]] entro domani mattina."),
  ("You", "Perfetto. Poi c'è il tema del server. [[slnc 1000]] Il costo mensile è salito a milleottocento euro [[slnc 600]] e non è chiaro il perché."),
  ("Flo", "È colpa dei log. [[slnc 800]] Teniamo tutti i log per novanta giorni, [[slnc 700]] ma ne servono solo trenta."),
  ("You", "Allora riduciamo a trenta giorni. Sara, [[slnc 600]] riesci a farlo questa settimana?"),
  ("Flo", "Sì, [[slnc 500]] lo faccio entro venerdì."),
  ("Eddy", "Ultima cosa: [[slnc 800]] il nuovo collega, Tommaso, inizia lunedì [[slnc 700]] e gli serve un portatile."),
  ("You", "Lo ordino io oggi pomeriggio. [[slnc 600]] Ci rivediamo giovedì prossimo alle dieci per fare il punto."),
];

/// What a good summary of `MEETING` says, each as words any of which shows it.
const FACTS: &[&[&str]] = &[&["aprile"], &["buoni", "regalo", "gift"], &["chiara", "marketing"], &["trenta", "30"], &["venerdì"], &["tommaso"], &["portatile", "laptop"], &["giovedì"]];

fn words(text: &str) -> Vec<String> {
  let fillers = ["ehm", "eh", "uhm", "mm"];
  text
    .to_lowercase()
    .split(|c: char| !(c.is_alphanumeric() || c == '\''))
    .filter(|w| !w.is_empty() && !fillers.contains(w))
    .map(str::to_string)
    .collect()
}

/// Word error rate of `heard` against `said`.
pub(super) fn wer(said: &str, heard: &str) -> f32 {
  let (a, b) = (words(said), words(heard));
  let mut row: Vec<usize> = (0..=b.len()).collect();
  for i in 1..=a.len() {
    let mut prev = row[0];
    row[0] = i;
    for j in 1..=b.len() {
      let cur = row[j];
      row[j] = (row[j] + 1).min(row[j - 1] + 1).min(prev + usize::from(a[i - 1] != b[j - 1]));
      prev = cur;
    }
  }
  row[b.len()] as f32 / a.len().max(1) as f32
}

/// `say` arguments for a speaker: Alice, the one natural Italian voice, at a pace of their own.
fn voice(speaker: &str) -> [&'static str; 4] {
  let rate = match speaker {
    "You" => "175",
    "Eddy" => "195",
    _ => "160",
  };
  ["-v", "Alice", "-r", rate]
}

/// The meeting as two 16 kHz WAVs, the microphone's and the call's, under `dir`.
fn meeting_wavs(dir: &std::path::Path) -> (PathBuf, PathBuf) {
  let gap = vec![0.0f32; 12_800];
  let (mut mic, mut call): (Vec<f32>, Vec<f32>) = (Vec::new(), Vec::new());
  for (n, (speaker, text)) in MEETING.iter().enumerate() {
    let (aiff, wav) = (dir.join(format!("m{n}.aiff")), dir.join(format!("m{n}.wav")));
    assert!(std::process::Command::new("say").args(voice(speaker)).arg("-o").arg(&aiff).arg(text).status().unwrap().success());
    assert!(std::process::Command::new("afconvert").args(["-f", "WAVE", "-d", "LEI16@16000", "-c", "1"]).arg(&aiff).arg(&wav).status().unwrap().success());
    let said: Vec<f32> = super::audio::read_wav(&wav).unwrap().into_iter().map(|s| s * 0.5).collect();
    let (speaking, quiet) = if *speaker == "You" { (&mut mic, &mut call) } else { (&mut call, &mut mic) };
    quiet.extend(std::iter::repeat_n(0.0, said.len()));
    speaking.extend(said);
    mic.extend(&gap);
    call.extend(&gap);
  }
  let write = |name: &str, samples: &[f32]| {
    let path = dir.join(name);
    let mut w = super::audio::WavWriter::create(&path).unwrap();
    w.write(samples).unwrap();
    w.finish().unwrap();
    path
  };
  (write("mic.wav", &mic), write("call.wav", &call))
}

/// The recorder's final lines as the app keeps them: (source, at, text), in time order. A line read
/// again takes the place of the first.
pub(super) fn kept(events: &[Value]) -> Vec<(String, f64, String)> {
  let mut out: Vec<(String, f64, String)> = Vec::new();
  for event in events.iter().filter(|e| e["final"] == true) {
    let line = (event["source"].as_str().unwrap().to_string(), event["at"].as_f64().unwrap(), event["text"].as_str().unwrap().to_string());
    out.retain(|l| (&l.0, l.1) != (&line.0, line.1));
    out.push(line);
  }
  out.retain(|l| !l.2.is_empty());
  out.sort_by(|a, b| a.1.total_cmp(&b.1));
  out
}

fn transcribed(model: &std::path::Path, mic: &std::path::Path, call: &std::path::Path) -> Vec<(String, f64, String)> {
  let lines: Arc<Mutex<Vec<Value>>> = Arc::default();
  let sink = lines.clone();
  let engine = Engine::load(model, Arc::new(move |v| sink.lock().unwrap().push(v))).unwrap();
  super::transcribe::transcribe_wav(&engine, mic, Source::Mic).unwrap();
  super::transcribe::transcribe_wav(&engine, call, Source::System).unwrap();
  engine.finish();
  let events = lines.lock().unwrap();
  kept(&events)
}

fn mmss(at: f64) -> String {
  format!("{:02}:{:02}", (at / 60.0) as u32, (at % 60.0) as u32)
}

fn label(source: &str) -> &'static str {
  if source == "mic" { "You" } else { "Others" }
}

/// Meeting quality, end to end on this computer: voices → the speech model → the summary. Prints the
/// transcript's word error rate and how cut up it is, then the summary and which facts it kept. Run with
/// `ANNOTO_TEST_MODEL=<speech dir> ANNOTO_TEST_LLM=<summary dir> cargo test --lib eval_meeting -- --ignored --nocapture`.
#[test]
#[ignore]
fn eval_meeting_quality() {
  let Some((model, llm)) = dirs() else {
    eprintln!("skipped: set ANNOTO_TEST_MODEL and ANNOTO_TEST_LLM");
    return;
  };
  let dir = std::env::temp_dir().join(format!("annoto-eval-meeting-{}", std::process::id()));
  std::fs::create_dir_all(&dir).unwrap();
  let (mic, call) = meeting_wavs(&dir);
  let started = std::time::Instant::now();
  let lines = transcribed(&model, &mic, &call);
  let clean = |t: &str| t.split("[[").map(|p| p.split_once("]]").map_or(p, |(_, rest)| rest)).collect::<String>();
  let said = |you: bool| MEETING.iter().filter(|(s, _)| (*s == "You") == you).map(|(_, t)| clean(t)).collect::<Vec<_>>().join(" ");
  let heard = |source: &str| lines.iter().filter(|l| l.0 == source).map(|l| l.2.as_str()).collect::<Vec<_>>().join(" ");
  println!("\n--- transcript ({:.1}s) ---", started.elapsed().as_secs_f32());
  for (source, at, text) in &lines {
    println!("{} {}: {text}", mmss(*at), label(source));
  }
  let words_per_line = lines.iter().map(|l| words(&l.2).len()).sum::<usize>() as f32 / lines.len().max(1) as f32;
  println!("\nlines: {} for {} turns, {words_per_line:.1} words a line", lines.len(), MEETING.len());
  println!("WER you: {:.1}%  others: {:.1}%", 100.0 * wer(&said(true), &heard("mic")), 100.0 * wer(&said(false), &heard("system")));

  let transcript = lines.iter().map(|(s, at, t)| format!("{} {}: {t}", mmss(*at), label(s))).collect::<Vec<_>>().join("\n");
  // The engine samples: one run says little, three show what it usually writes.
  let runs = std::env::var("ANNOTO_EVAL_RUNS").ok().and_then(|r| r.parse().ok()).unwrap_or(3);
  for run in 1..=runs {
    let started = std::time::Instant::now();
    let summary = tauri::async_runtime::block_on(async {
      let part = super::summary::part(&llm, &transcript).await?;
      super::summary::whole(&llm, &[part]).await
    })
    .unwrap();
    let text = summary.to_string().to_lowercase();
    let kept: Vec<&str> = FACTS.iter().filter(|f| f.iter().any(|w| text.contains(w))).map(|f| f[0]).collect();
    println!("\n--- summary {run} ({:.1}s) ---\n{}", started.elapsed().as_secs_f32(), serde_json::to_string_pretty(&summary).unwrap());
    println!("facts kept: {}/{} {kept:?}", kept.len(), FACTS.len());
  }
}
