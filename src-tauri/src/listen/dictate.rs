//! Dictation: Annoto started again with `--listen --dictate --model <dir>`. Only the microphone and
//! nothing written to disk: its speech becomes `text` lines as in a recording; on `stop` (or stdin
//! closing) what is left is decoded, `stopped` said, and the process ends.

use std::io::BufRead;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Sender};
use std::sync::Arc;

use serde_json::json;

use super::audio::RATE;
use super::capture;
use super::recorder::{heard, in_time, level, next, wait_for_stop, Levels, MicCleaner, DEVICE_START, LEVEL_EVERY};
use super::transcribe::{Emit, Engine, Source};

pub fn dictate(model_dir: &Path, emit: &Emit) -> Result<(), String> {
  let on_error: Box<dyn Fn(String) + Send> = {
    let emit = emit.clone();
    Box::new(move |e| emit(json!({ "type": "warning", "message": format!("The microphone stopped: {e}") })))
  };
  dictate_with(model_dir, move |tx| capture::open_mic(tx, on_error), std::io::stdin().lock(), emit)
}

/// `open_mic` sends 16 kHz mono chunks until what it returns is dropped; a line `stop` on `input`
/// (or its end) ends the dictation.
fn dictate_with<M, T>(model_dir: &Path, open_mic: M, input: impl BufRead, emit: &Emit) -> Result<(), String>
where
  M: FnOnce(Sender<Vec<f32>>) -> Result<T, String> + Send + 'static,
  T: Send + 'static,
{
  // The microphone before the model: the first words wait in the channel while the model loads.
  let (tx, rx) = mpsc::channel();
  let mic = in_time(DEVICE_START, move || open_mic(tx)).map_err(|e| format!("The microphone did not start: {e}"))?;
  emit(json!({ "type": "started", "mic": true, "system": false, "transcribing": true }));
  // Dictation types each line as it comes: one read again later has nowhere to go.
  let lines: Emit = {
    let emit = emit.clone();
    Arc::new(move |event| if event["again"] != true { emit(event) })
  };
  let engine = Engine::load(model_dir, lines)?;
  let stop = Arc::new(AtomicBool::new(false));
  let levels = Arc::new(Levels::default());

  let reader = {
    let (stop, levels, emit) = (stop.clone(), levels.clone(), emit.clone());
    std::thread::spawn(move || {
      let (mut said, mut kept) = (false, Vec::new());
      let mut cleaner = MicCleaner::new();
      while let Some(chunk) = next(&rx, &stop) {
        said = heard(said, &chunk, Source::Mic, &emit);
        levels.hear(Source::Mic, level(&chunk));
        kept.extend(cleaner.clean(&chunk, None));
      }
      kept
    })
  };
  let meters = {
    let (stop, levels, emit) = (stop.clone(), levels.clone(), emit.clone());
    std::thread::spawn(move || {
      while !stop.load(Ordering::SeqCst) {
        std::thread::sleep(LEVEL_EVERY);
        let (mic, _) = levels.take();
        emit(json!({ "type": "level", "mic": (mic * 100.0).round() / 100.0, "system": 0.0 }));
      }
    })
  };

  wait_for_stop(input);
  drop(mic);
  stop.store(true, Ordering::SeqCst);
  let samples = reader.join().map_err(|_| "The dictation thread failed".to_string())?;
  let _ = meters.join();
  let seconds = samples.len() as f64 / RATE as f64;
  // Decoded whole: cut into lines by the voice detector, the first word of a line can go missing.
  // ponytail: past WHOLE_MAX the lines come back, to keep the engine's memory in bounds.
  if samples.len() <= WHOLE_MAX {
    engine.decode(Source::Mic, samples);
  } else {
    let mut listener = engine.listener(Source::Mic, false)?;
    listener.feed(&samples);
    listener.flush();
  }
  engine.finish();
  emit(json!({ "type": "stopped", "audio": null, "seconds": seconds, "transcribed": true }));
  Ok(())
}

/// Dictation this long or shorter is decoded in one go.
const WHOLE_MAX: usize = 60 * RATE as usize;

#[cfg(test)]
mod tests {
  use super::*;
  use serde_json::Value;
  use std::io::Cursor;
  use std::path::PathBuf;
  use std::sync::Mutex;

  fn collect() -> (Emit, Arc<Mutex<Vec<Value>>>) {
    let lines: Arc<Mutex<Vec<Value>>> = Arc::default();
    let sink = lines.clone();
    (Arc::new(move |v| sink.lock().unwrap().push(v)), lines)
  }

  /// A microphone that has already said `samples`, then goes quiet.
  fn said(samples: Vec<f32>) -> impl FnOnce(Sender<Vec<f32>>) -> Result<(), String> + Send + 'static {
    move |tx| {
      for chunk in samples.chunks(1600) {
        let _ = tx.send(chunk.to_vec());
      }
      Ok(())
    }
  }

  #[test]
  fn no_microphone_is_an_error_before_anything_starts() {
    let (emit, lines) = collect();
    let none = |_: Sender<Vec<f32>>| Err::<(), String>("No microphone".into());
    let err = dictate_with(Path::new("/nowhere"), none, Cursor::new("stop\n"), &emit).unwrap_err();
    assert_eq!(err, "The microphone did not start: No microphone");
    assert!(lines.lock().unwrap().is_empty());
  }

  #[test]
  fn a_missing_model_is_an_error_after_the_microphone_started() {
    let (emit, lines) = collect();
    let err = dictate_with(Path::new("/nowhere"), said(vec![0.0; 1600]), Cursor::new("stop\n"), &emit).unwrap_err();
    assert_eq!(err, "Could not load the speech model");
    assert_eq!(lines.lock().unwrap()[0]["type"], "started");
  }

  #[test]
  fn what_was_said_before_the_stop_becomes_text_then_stopped() {
    let Some(model) = std::env::var_os("ANNOTO_TEST_MODEL").map(PathBuf::from) else {
      eprintln!("skipped: set ANNOTO_TEST_MODEL to the model folder");
      return;
    };
    if !cfg!(target_os = "macos") {
      return;
    }
    let dir = std::env::temp_dir().join(format!("annoto-dictate-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let (aiff, wav) = (dir.join("s.aiff"), dir.join("s.wav"));
    assert!(std::process::Command::new("say").args(["-v", "Alice", "-o"]).arg(&aiff).arg("Domani ci vediamo alle quattro in ufficio.").status().unwrap().success());
    assert!(std::process::Command::new("afconvert").args(["-f", "WAVE", "-d", "LEI16@16000", "-c", "1"]).arg(&aiff).arg(&wav).status().unwrap().success());
    // Half a second of room before a quiet voice, as after a press of the shortcut.
    let voice = crate::listen::audio::read_wav(&wav).unwrap();
    let samples: Vec<f32> = std::iter::repeat_n(0.0005f32, 8_000).chain(voice.into_iter().map(|s| s * 0.1)).collect();
    let (emit, lines) = collect();
    dictate_with(&model, said(samples), Cursor::new("stop\n"), &emit).unwrap();
    let lines = lines.lock().unwrap();
    let kinds: Vec<&str> = lines.iter().filter(|l| l["type"] != "level").map(|l| l["type"].as_str().unwrap()).collect();
    assert_eq!((kinds.first(), kinds.last()), (Some(&"started"), Some(&"stopped")), "{kinds:?}");
    let text: String = lines.iter().filter_map(|l| l["text"].as_str()).collect::<Vec<_>>().join(" ").to_lowercase();
    // The first word too: lines cut by the voice detector lost it.
    assert!(text.starts_with("domani") && text.contains("ufficio"), "{text}");
  }

  #[test]
  fn silence_gives_one_empty_line_then_stopped() {
    let Some(model) = std::env::var_os("ANNOTO_TEST_MODEL").map(PathBuf::from) else {
      eprintln!("skipped: set ANNOTO_TEST_MODEL to the model folder");
      return;
    };
    let (emit, lines) = collect();
    dictate_with(&model, said(vec![0.0; 16_000 * 3]), Cursor::new("stop\n"), &emit).unwrap();
    let lines = lines.lock().unwrap();
    let texts: Vec<&str> = lines.iter().filter_map(|l| l["text"].as_str()).collect();
    assert_eq!(texts, [""]);
    assert_eq!(lines.last().unwrap()["type"], "stopped");
  }
}
