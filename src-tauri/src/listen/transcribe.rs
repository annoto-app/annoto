//! Transcription (meeting recording spec §3): Silero VAD cuts each source's speech into lines — a
//! pause of 1 s or 30 s of speech ends one — and one decoder thread runs Parakeet TDT 0.6B v3 over
//! them in order, for both sources. While a line is being spoken, what was said so far is decoded
//! about every 1.5 s, when nothing else waits for the decoder. Short lines are read after earlier
//! speech, which keeps the engine on the meeting's language (`primer.rs`).

use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::mpsc::{self, Sender};
use std::sync::Arc;
use std::thread::JoinHandle;

use serde_json::{json, Value};
use sherpa_onnx::{OfflineRecognizer, OfflineRecognizerConfig, OfflineTransducerModelConfig, SileroVadModelConfig, VadModelConfig, VoiceActivityDetector};

use super::audio::{WavReader, RATE};
use super::primer::{Primer, Said};

/// Where the lines go: one JSON object each.
pub type Emit = Arc<dyn Fn(Value) + Send + Sync>;

/// Silero's window at 16 kHz.
const WINDOW: usize = 512;
/// Speech between two decodes of the line still being said.
const PARTIAL_EVERY: usize = 24_000;
/// A pause this long ends a line. Shorter cuts sentences where people stop to think, and the
/// engine, given a few words alone, takes Italian for English (spec §3).
const SILENCE_S: f32 = 1.0;
/// The longest line: past it the VAD cuts, maybe mid-word. The engine reads 30 s at once easily.
const LINE_MAX_S: f32 = 30.0;
/// Kept before the VAD says speech, so a line's first word is not cut: the VAD hears it late, and
/// the engine, given a line that starts mid-word, drops or mishears that word (spec §3).
const LOOKBACK: usize = 4_800;
/// The audio kept to put `LOOKBACK` before a line once the VAD ends it: the longest line, the pause
/// that ends it, and a second to spare.
const HISTORY: usize = ((LINE_MAX_S + SILENCE_S + 1.0) * RATE as f32) as usize + LOOKBACK;
/// Microphone speech shorter or quieter than this is echo residue or a murmur, which the engine
/// turns into "Yeah." or "I don't know" (spec §3): not worth a line.
const MIC_MIN_SECONDS: f32 = 0.6;
const MIC_MIN_DBFS: f32 = -45.0;

/// Whether a finished segment of `source` should be decoded.
fn worth_decoding(samples: &[f32], source: Source) -> bool {
  if source != Source::Mic {
    return true;
  }
  let rms = (samples.iter().map(|s| s * s).sum::<f32>() / samples.len().max(1) as f32).sqrt();
  samples.len() as f32 / RATE as f32 >= MIC_MIN_SECONDS && rms > 0.0 && 20.0 * rms.log10() >= MIC_MIN_DBFS
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Source {
  Mic,
  System,
}

impl Source {
  pub fn as_str(self) -> &'static str {
    match self {
      Source::Mic => "mic",
      Source::System => "system",
    }
  }
}

struct Job {
  source: Source,
  samples: Vec<f32>,
  at: f64,
  is_final: bool,
}

/// The words said in `samples` from `from` seconds on.
fn words_from(recognizer: &OfflineRecognizer, samples: &[f32], from: f32) -> String {
  let stream = recognizer.create_stream();
  stream.accept_waveform(RATE as i32, samples);
  recognizer.decode(&stream);
  let Some(heard) = stream.get_result() else { return String::new() };
  if from <= 0.0 {
    return heard.text.trim().to_string();
  }
  after(&heard.tokens, &heard.timestamps.unwrap_or_default(), from)
}

/// The words of `tokens` (pieces of words, a new word's first one opening with a space) timed from
/// `from` seconds on. What comes before the first whole word is left out: it ends the one before.
fn after(tokens: &[String], times: &[f32], from: f32) -> String {
  let later = tokens.iter().zip(times).filter(|(_, at)| **at >= from).map(|(token, _)| token.replace('▁', " "));
  later.skip_while(|token| !token.starts_with(' ')).collect::<String>().trim().to_string()
}

/// The loaded model and its decoder thread. Drop every `Listener` before `finish`.
pub struct Engine {
  jobs: Sender<Job>,
  queued: Arc<AtomicUsize>,
  decoder: JoinHandle<()>,
  vad_model: PathBuf,
}

impl Engine {
  pub fn load(dir: &Path, emit: Emit) -> Result<Engine, String> {
    let file = |name: &str| Some(dir.join(name).to_string_lossy().into_owned());
    let mut config = OfflineRecognizerConfig::default();
    config.model_config.transducer = OfflineTransducerModelConfig { encoder: file("encoder.int8.onnx"), decoder: file("decoder.int8.onnx"), joiner: file("joiner.int8.onnx") };
    config.model_config.tokens = file("tokens.txt");
    config.model_config.model_type = Some("nemo_transducer".into());
    config.model_config.num_threads = 2;
    let recognizer = OfflineRecognizer::create(&config).ok_or("Could not load the speech model")?;
    let (jobs, inbox) = mpsc::channel::<Job>();
    let queued = Arc::new(AtomicUsize::new(0));
    let waiting = queued.clone();
    let decoder = std::thread::spawn(move || {
      let decode = |samples: &[f32], from: f32| words_from(&recognizer, samples, from);
      let say = |source: Source, is_final: bool, text: &str, at: f64| json!({ "type": "text", "source": source.as_str(), "final": is_final, "text": text, "at": at });
      // A line already said, read again now that the language is known: its text takes the place of the first.
      let correct = |lines: Vec<(Said, String)>| {
        for (line, text) in lines {
          let mut event = say(line.source, true, &text, line.at);
          event["again"] = json!(true);
          emit(event);
        }
      };
      let mut primer = Primer::default();
      for job in inbox {
        // An empty final is a segment not worth decoding: it only clears the line shown while spoken.
        let text = if job.samples.is_empty() { String::new() } else { primer.read(job.source, &job.samples, &decode) };
        // A final line always goes out — empty, it clears the line shown while it was spoken.
        if job.is_final || !text.is_empty() {
          emit(say(job.source, job.is_final, &text, job.at));
        }
        if job.is_final {
          correct(primer.learn(Said { source: job.source, at: job.at, samples: job.samples }, &text, &decode));
        }
        waiting.fetch_sub(1, Ordering::SeqCst);
      }
      correct(primer.last(&decode));
    });
    Ok(Engine { jobs, queued, decoder, vad_model: dir.join("silero_vad.onnx") })
  }

  /// One source's voice detector, sending its lines to this engine.
  pub fn listener(&self, source: Source, partials: bool) -> Result<Listener, String> {
    let mut config = VadModelConfig::default();
    config.silero_vad = SileroVadModelConfig {
      model: Some(self.vad_model.to_string_lossy().into_owned()),
      threshold: 0.5,
      min_silence_duration: SILENCE_S,
      min_speech_duration: 0.25,
      max_speech_duration: LINE_MAX_S,
      window_size: WINDOW as i32,
    };
    config.sample_rate = RATE as i32;
    let vad = VoiceActivityDetector::create(&config, 60.0).ok_or("Could not load the voice detector")?;
    Ok(Listener {
      vad,
      source,
      jobs: self.jobs.clone(),
      queued: self.queued.clone(),
      partials,
      window: Vec::with_capacity(WINDOW * 4),
      fed: 0,
      speaking: false,
      speech: Vec::new(),
      since_partial: 0,
      history: VecDeque::with_capacity(HISTORY + WINDOW),
      last_end: 0,
    })
  }

  /// One whole utterance as one final line (dictation), unless it is too short or quiet to be speech.
  pub fn decode(&self, source: Source, samples: Vec<f32>) {
    let kept = if worth_decoding(&samples, source) { samples } else { Vec::new() };
    self.queued.fetch_add(1, Ordering::SeqCst);
    if self.jobs.send(Job { source, samples: kept, at: 0.0, is_final: true }).is_err() {
      self.queued.fetch_sub(1, Ordering::SeqCst);
    }
  }

  /// Waits for every queued line to be decoded and said.
  pub fn finish(self) {
    drop(self.jobs);
    let _ = self.decoder.join();
  }
}

/// One source's speech, cut into lines for the decoder.
pub struct Listener {
  vad: VoiceActivityDetector,
  source: Source,
  jobs: Sender<Job>,
  queued: Arc<AtomicUsize>,
  partials: bool,
  /// Samples not yet a whole VAD window.
  window: Vec<f32>,
  /// Samples given to the VAD so far.
  fed: usize,
  speaking: bool,
  /// The line being said, for partials.
  speech: Vec<f32>,
  since_partial: usize,
  /// The last `HISTORY` samples given to the VAD, ending at `fed`.
  history: VecDeque<f32>,
  /// Where the last line ended: the next one's lookback never reaches back into it.
  last_end: usize,
}

impl Listener {
  /// 16 kHz mono samples, in any amount.
  pub fn feed(&mut self, samples: &[f32]) {
    self.window.extend_from_slice(samples);
    let whole = self.window.len() / WINDOW * WINDOW;
    let ready: Vec<f32> = self.window.drain(..whole).collect();
    for window in ready.chunks(WINDOW) {
      self.vad.accept_waveform(window);
      self.fed += window.len();
      if self.partials {
        self.follow(window);
      }
      self.history.extend(window);
      let extra = self.history.len().saturating_sub(HISTORY);
      self.history.drain(..extra);
      self.send_lines();
    }
  }

  /// The end of the audio: what is left becomes the last line.
  pub fn flush(&mut self) {
    if !self.window.is_empty() {
      let mut last = std::mem::take(&mut self.window);
      last.resize(WINDOW, 0.0);
      self.vad.accept_waveform(&last);
    }
    self.vad.flush();
    self.send_lines();
  }

  /// Keeps the line being said and, every `PARTIAL_EVERY` samples of it, decodes it so far.
  fn follow(&mut self, window: &[f32]) {
    if self.vad.detected() {
      if !self.speaking {
        self.speaking = true;
        self.speech = self.history.range(self.history.len().saturating_sub(LOOKBACK)..).copied().collect();
        self.since_partial = 0;
      }
      self.speech.extend_from_slice(window);
      self.since_partial += window.len();
      if self.since_partial >= PARTIAL_EVERY && self.queued.load(Ordering::SeqCst) == 0 {
        self.since_partial = 0;
        let at = (self.fed - self.speech.len()) as f64 / RATE as f64;
        self.send(self.speech.clone(), at, false);
      }
    } else if self.speaking {
      self.speaking = false;
      self.speech.clear();
    }
  }

  fn send_lines(&mut self) {
    while let Some(segment) = self.vad.front() {
      let samples = segment.samples();
      let start = segment.start().max(0) as usize;
      let kept = if worth_decoding(samples, self.source) {
        let mut line = kept_between(&self.history, self.fed, start.saturating_sub(LOOKBACK).max(self.last_end), start);
        line.extend_from_slice(samples);
        line
      } else {
        Vec::new()
      };
      self.last_end = start + samples.len();
      self.send(kept, start as f64 / RATE as f64, true);
      self.vad.pop();
      self.speech.clear();
      self.since_partial = 0;
    }
  }

  fn send(&self, samples: Vec<f32>, at: f64, is_final: bool) {
    self.queued.fetch_add(1, Ordering::SeqCst);
    if self.jobs.send(Job { source: self.source, samples, at, is_final }).is_err() {
      self.queued.fetch_sub(1, Ordering::SeqCst);
    }
  }
}

/// The samples from `from` to `to` (counted since the start) still in `history`, which ends at `fed`.
fn kept_between(history: &VecDeque<f32>, fed: usize, from: usize, to: usize) -> Vec<f32> {
  let first = fed - history.len();
  let (from, to) = (from.max(first) - first, (to.max(first) - first).min(history.len()));
  history.range(from.min(to)..to).copied().collect()
}

/// Holds a reader back while more than `max` lines wait for the decoder — a recording read from disk
/// would otherwise queue all its speech in memory — unless the decoder is gone.
fn wait_for_room(queued: &AtomicUsize, max: usize, decoding: impl Fn() -> bool) {
  while queued.load(Ordering::SeqCst) > max && decoding() {
    std::thread::sleep(std::time::Duration::from_millis(10));
  }
}

/// Lines a recording read from disk may have waiting for the decoder (each up to 30 s of speech).
const QUEUED_FROM_DISK: usize = 2;

/// A recorded source, read in pieces, transcribed as final lines only.
pub fn transcribe_wav(engine: &Engine, wav: &Path, source: Source) -> Result<(), String> {
  let mut reader = WavReader::open(wav).map_err(|e| e.to_string())?;
  let mut listener = engine.listener(source, false)?;
  let mut buf = vec![0.0; RATE as usize];
  loop {
    let n = reader.read(&mut buf).map_err(|e| e.to_string())?;
    if n == 0 {
      break;
    }
    listener.feed(&buf[..n]);
    wait_for_room(&engine.queued, QUEUED_FROM_DISK, || !engine.decoder.is_finished());
  }
  listener.flush();
  Ok(())
}

#[cfg(test)]
mod tests {
  use super::*;
  use std::sync::Mutex;

  /// The model folder for these tests: `ANNOTO_TEST_MODEL` (the download is 670 MB, so CI skips them).
  fn test_model() -> Option<PathBuf> {
    let dir = std::env::var_os("ANNOTO_TEST_MODEL").map(PathBuf::from);
    if dir.is_none() {
      eprintln!("skipped: set ANNOTO_TEST_MODEL to the model folder");
    }
    dir
  }

  /// `text` spoken by macOS' `say`, as 16 kHz mono; None elsewhere.
  fn speech(text: &str, voice: &str) -> Option<PathBuf> {
    if !cfg!(target_os = "macos") {
      eprintln!("skipped: speech fixtures come from macOS' say");
      return None;
    }
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
    let dir = std::env::temp_dir().join(format!("annoto-speech-{}-{stamp}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let (aiff, wav) = (dir.join("s.aiff"), dir.join("s.wav"));
    assert!(std::process::Command::new("say").args(["-v", voice, "-o"]).arg(&aiff).arg(text).status().unwrap().success());
    assert!(std::process::Command::new("afconvert").args(["-f", "WAVE", "-d", "LEI16@16000", "-c", "1"]).arg(&aiff).arg(&wav).status().unwrap().success());
    Some(wav)
  }

  fn collect() -> (Emit, Arc<Mutex<Vec<Value>>>) {
    let lines: Arc<Mutex<Vec<Value>>> = Arc::default();
    let sink = lines.clone();
    (Arc::new(move |v| sink.lock().unwrap().push(v)), lines)
  }

  fn tone(seconds: f32, dbfs: f32) -> Vec<f32> {
    let amp = 10f32.powf(dbfs / 20.0) * std::f32::consts::SQRT_2;
    (0..(seconds * 16_000.0) as usize).map(|i| amp * (i as f32 * 0.07).sin()).collect()
  }

  #[test]
  fn quiet_or_short_mic_speech_is_not_decoded() {
    assert!(!worth_decoding(&tone(0.4, -20.0), Source::Mic));
    assert!(!worth_decoding(&tone(2.0, -50.0), Source::Mic));
    assert!(worth_decoding(&tone(2.0, -20.0), Source::Mic));
    assert!(worth_decoding(&tone(2.0, -50.0), Source::System));
  }

  #[test]
  fn the_words_after_a_cut_start_with_a_whole_one() {
    let after = |tokens: &[&str], times: &[f32]| super::after(&tokens.iter().map(ToString::to_string).collect::<Vec<_>>(), times, 3.1);
    assert_eq!(after(&[" negozi", ".", " Va", " bene", "."], &[2.4, 3.2, 3.4, 3.6, 3.8]), "Va bene.");
    // The earlier speech ended mid-word: what the engine made of its end belongs to it.
    assert_eq!(after(&[" pre", "oc", "cup", "azione", ".", "▁Non", "▁lo", "▁so", "."], &[3.0, 3.2, 3.2, 3.2, 3.2, 3.4, 3.5, 3.7, 3.8]), "Non lo so.");
    assert_eq!(after(&[" ord", "ata", "."], &[3.0, 3.1, 3.2]), "");
  }

  #[test]
  fn reading_waits_for_the_decoder_to_catch_up() {
    let queued = Arc::new(AtomicUsize::new(5));
    let decoder = queued.clone();
    std::thread::spawn(move || {
      std::thread::sleep(std::time::Duration::from_millis(80));
      decoder.store(2, Ordering::SeqCst);
    });
    let started = std::time::Instant::now();
    wait_for_room(&queued, 2, || true);
    assert!(started.elapsed() >= std::time::Duration::from_millis(60), "{:?}", started.elapsed());
  }

  #[test]
  fn a_line_gets_the_audio_just_before_it_while_kept() {
    // Samples 100..110 kept, valued as their position.
    let history: VecDeque<f32> = (100..110).map(|i| i as f32).collect();
    assert_eq!(kept_between(&history, 110, 105, 108), vec![105.0, 106.0, 107.0]);
    assert_eq!(kept_between(&history, 110, 90, 102), vec![100.0, 101.0]);
    assert!(kept_between(&history, 110, 50, 60).is_empty());
    assert!(kept_between(&history, 110, 108, 105).is_empty());
  }

  #[test]
  fn a_gone_decoder_does_not_hold_the_reader() {
    wait_for_room(&AtomicUsize::new(5), 2, || false);
  }

  #[test]
  fn an_italian_file_becomes_final_lines() {
    let Some(model) = test_model() else { return };
    let Some(wav) = speech("Buongiorno a tutti. Oggi parliamo del rilascio di venerdì. Marco, puoi preparare la presentazione entro giovedì?", "Alice") else { return };
    let (emit, lines) = collect();
    let engine = Engine::load(&model, emit).unwrap();
    transcribe_wav(&engine, &wav, Source::Mic).unwrap();
    engine.finish();
    let lines = lines.lock().unwrap();
    let text: String = lines.iter().map(|l| l["text"].as_str().unwrap().to_lowercase()).collect::<Vec<_>>().join(" ");
    assert!(text.contains("venerdì") && text.contains("giovedì"), "{text}");
    assert!(lines.iter().all(|l| l["source"] == "mic" && l["final"] == true), "{lines:?}");
    let at: Vec<f64> = lines.iter().map(|l| l["at"].as_f64().unwrap()).collect();
    assert!(at.windows(2).all(|w| w[0] <= w[1]), "{at:?}");
  }

  /// `samples` in a room: its noise 12 dB under the voice, the same at every run.
  fn in_a_room(samples: &[f32]) -> Vec<f32> {
    let voice: Vec<f32> = samples.iter().copied().filter(|s| s.abs() > 0.005).collect();
    let rms = (voice.iter().map(|s| s * s).sum::<f32>() / voice.len() as f32).sqrt();
    // Uniform noise of amplitude a has an RMS of a/√3; 12 dB under is a quarter.
    let amp = rms / 4.0 * 3f32.sqrt();
    let mut seed = 7u32;
    let mut noise = || {
      seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
      (seed as f32 / u32::MAX as f32 * 2.0 - 1.0) * amp
    };
    samples.iter().map(|s| s + noise()).collect()
  }

  /// Lines of an everyday conversation, each its own line to the voice detector: (word error rate, what was kept).
  fn conversation(model: &Path, said: &[&str]) -> Option<(f32, String)> {
    let wav = speech(&said.join(" [[slnc 1700]] "), "Alice")?;
    let samples = in_a_room(&crate::listen::audio::read_wav(&wav).unwrap());
    let (emit, events) = collect();
    let engine = Engine::load(model, emit).unwrap();
    let mut listener = engine.listener(Source::System, false).unwrap();
    listener.feed(&samples);
    listener.flush();
    drop(listener);
    engine.finish();
    let lines = crate::listen::eval::kept(&events.lock().unwrap());
    let heard = lines.into_iter().map(|l| l.2).collect::<Vec<_>>().join(" ");
    Some((crate::listen::eval::wer(&said.join(" "), &heard), heard))
  }

  #[test]
  fn short_italian_lines_are_not_taken_for_english() {
    let Some(model) = test_model() else { return };
    let long = "Allora, oggi dobbiamo decidere la data di uscita della nuova versione per i negozi.";
    let short = ["Ma dai.", "Non lo so.", "Senti un po'.", "Sono d'accordo.", "Lo faccio io.", "Hai ragione.", "Dimmi tutto.", "Fammi vedere.", "Ma sei sicuro?", "Io direi di no."];
    // The language known from the start; only from the middle; and never but from the short lines together.
    let first = [&[long][..], &short].concat();
    let middle = [&short[..5], &[long], &short[5..]].concat();
    for said in [&first[..], &middle, &short] {
      let Some((wer, heard)) = conversation(&model, said) else { return };
      println!("{:.1}% {heard}", wer * 100.0);
      assert!(wer < 0.25, "{:.1}% {heard}", wer * 100.0);
    }
  }

  #[test]
  fn live_feeding_gives_partials_before_the_final() {
    let Some(model) = test_model() else { return };
    let Some(wav) = speech("This is a long and continuous sentence, said without stopping, to see the text appear while the person is still talking about this afternoon's meeting.", "Samantha") else { return };
    let samples = crate::listen::audio::read_wav(&wav).unwrap();
    let (emit, lines) = collect();
    let engine = Engine::load(&model, emit).unwrap();
    let mut listener = engine.listener(Source::System, true).unwrap();
    for chunk in samples.chunks(1600) {
      listener.feed(chunk);
      std::thread::sleep(std::time::Duration::from_millis(25));
    }
    listener.flush();
    drop(listener);
    engine.finish();
    let lines = lines.lock().unwrap();
    let first_final = lines.iter().position(|l| l["final"] == true).expect("a final line");
    assert!(lines[..first_final].iter().any(|l| l["final"] == false), "{lines:?}");
  }

  #[test]
  fn silence_gives_no_line() {
    let Some(model) = test_model() else { return };
    let (emit, lines) = collect();
    let engine = Engine::load(&model, emit).unwrap();
    let mut listener = engine.listener(Source::Mic, true).unwrap();
    listener.feed(&vec![0.0; 16_000 * 5]);
    listener.flush();
    drop(listener);
    engine.finish();
    assert!(lines.lock().unwrap().is_empty());
  }
}
