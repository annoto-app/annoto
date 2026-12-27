//! The recorder (meeting recording spec §3): Annoto started again with `--listen`, so a crash in
//! audio or model code ends a recording, never the app. It speaks one JSON object per line on
//! stdout and stops on `stop` on stdin — or when stdin closes, because the app has gone.
//!
//! `--out <dir> --model <dir>` records the microphone and the call into `<dir>`, transcribing as
//! it goes when the model is there, and leaves `meeting.webm`; `--file <wav> --model <dir>` reads
//! a 16 kHz WAV through the same transcription, as the microphone (tests); `--dictate --model <dir>`
//! is dictation (`dictate.rs`).

use std::collections::VecDeque;
use std::io::{BufRead, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{json, Value};

use super::audio::{self, WavWriter, RATE};
use super::capture;
use super::echo::{MicProcessor, FRAME};
use super::model;
use super::transcribe::{transcribe_wav, Emit, Engine, Listener, Source};

/// Lateness of the call track, past which silence is added (device start-up stays under it).
const GAP_TOLERANCE: u64 = 3_200;

/// Silence to add before a call chunk so the track keeps wall-clock time: WASAPI loopback sends
/// nothing while nothing plays, and the call's lines and the mix must stay in step with the mic.
fn missing_samples(elapsed: Duration, written: u64, incoming: usize) -> usize {
  let due = (elapsed.as_secs_f64() * RATE as f64) as u64;
  let behind = due.saturating_sub(written + incoming as u64);
  if behind > GAP_TOLERANCE {
    behind as usize
  } else {
    0
  }
}

/// How loud a chunk is for the strip's meters: its RMS from −60 dBFS (0) to full scale (1).
pub(super) fn level(samples: &[f32]) -> f32 {
  let rms = (samples.iter().map(|s| s * s).sum::<f32>() / samples.len().max(1) as f32).sqrt();
  if rms <= 0.0 {
    return 0.0;
  }
  ((20.0 * rms.log10() + 60.0) / 60.0).clamp(0.0, 1.0)
}

/// Each side's loudest chunk since the meters were last sent (f32 bits: non-negative floats order
/// like their bits, so `fetch_max` keeps the peak).
#[derive(Default)]
pub(super) struct Levels {
  mic: AtomicU32,
  system: AtomicU32,
}

impl Levels {
  pub(super) fn hear(&self, source: Source, value: f32) {
    let side = if source == Source::Mic { &self.mic } else { &self.system };
    side.fetch_max(value.to_bits(), Ordering::Relaxed);
  }

  pub(super) fn take(&self) -> (f32, f32) {
    (f32::from_bits(self.mic.swap(0, Ordering::Relaxed)), f32::from_bits(self.system.swap(0, Ordering::Relaxed)))
  }
}

/// How often the meters move.
pub(super) const LEVEL_EVERY: Duration = Duration::from_millis(100);

/// The call's last second, which the microphone's echo canceller reads from.
pub(super) type Reference = Arc<Mutex<VecDeque<f32>>>;

pub(super) fn arg(args: &[String], name: &str) -> Option<String> {
  args.iter().position(|a| a == name).and_then(|i| args.get(i + 1)).cloned()
}

/// One line on stdout. Once the app has gone the pipe is closed: the line is dropped, and the
/// recorder still finishes — its WAVs are removed — instead of panicking on the write.
fn write_line(out: &mut impl Write, line: &Value) {
  let _ = writeln!(out, "{line}").and_then(|_| out.flush());
}

pub fn main(args: &[String]) -> i32 {
  // `--mic-status`: the microphone permission as this new process reads it (see listen::mic_now).
  if args.iter().any(|a| a == "--mic-status") {
    println!("{}", super::permission::mic());
    return 0;
  }
  let emit: Emit = Arc::new(|line| write_line(&mut std::io::stdout().lock(), &line));
  let result = if let Some((duration, mic, call)) = check_request(args) {
    check(duration, mic, call, &emit)
  } else if args.iter().any(|a| a == "--dictate") {
    arg(args, "--model").ok_or_else(|| "Usage: annoto --listen --dictate --model <dir>".to_string()).and_then(|model| super::dictate::dictate(Path::new(&model), &emit))
  } else {
    match (arg(args, "--file"), arg(args, "--out"), arg(args, "--model")) {
    (Some(file), _, Some(model)) => run_file(Path::new(&file), Path::new(&model), &emit),
    (None, Some(out), Some(model)) => record(Path::new(&out), Path::new(&model), &emit),
    _ => Err("Usage: annoto --listen (--file <wav> | --out <dir>) --model <dir> | --check <seconds> --sources mic|call|both".into()),
    }
  };
  match result {
    Ok(()) => 0,
    Err(message) => {
      emit(json!({ "type": "error", "message": message }));
      1
    }
  }
}

/// A speaking voice on the microphone: about −30 dBFS on `level`'s scale. Room noise stays below.
pub const MIC_HEARD_LEVEL: f32 = 0.5;

/// `--check <seconds> --sources mic|call|both` (both when left out): which devices a check opens.
pub fn check_request(args: &[String]) -> Option<(Duration, bool, bool)> {
  let seconds: u64 = arg(args, "--check")?.parse().ok()?;
  let (mic, call) = match arg(args, "--sources").as_deref() {
    Some("mic") => (true, false),
    Some("call") => (false, true),
    _ => (true, true),
  };
  Some((Duration::from_secs(seconds), mic, call))
}

/// Settings' Allow and Test (settings spec §4): opens the devices for `duration`, says how loud each
/// side is and whether it heard it, writes nothing. A `stop` line ends it early (Record wins).
fn check(duration: Duration, mic: bool, call: bool, emit: &Emit) -> Result<(), String> {
  let stop = Arc::new(AtomicBool::new(false));
  let watch = stop.clone();
  std::thread::spawn(move || {
    wait_for_stop(std::io::stdin().lock());
    watch.store(true, Ordering::SeqCst);
  });
  check_with(duration, mic, call, |tx| capture::open_mic(tx, Box::new(|_| {})), |tx| capture::open_call(tx, Box::new(|_| {})), stop, emit)
}

pub fn check_with<M, C>(duration: Duration, want_mic: bool, want_call: bool, open_mic: M, open_call: C, stop: Arc<AtomicBool>, emit: &Emit) -> Result<(), String>
where
  M: FnOnce(mpsc::Sender<Vec<f32>>) -> Result<capture::Capture, String> + Send + 'static,
  C: FnOnce(mpsc::Sender<Vec<f32>>) -> Result<capture::Capture, String> + Send + 'static,
{
  let (mic_tx, mic_rx) = mpsc::channel();
  let mic = want_mic.then(|| in_time(DEVICE_START, move || open_mic(mic_tx)).map_err(|e| warn(emit, format!("The microphone did not start: {e}"))).ok()).flatten();
  let (call_tx, call_rx) = mpsc::channel();
  let call = want_call.then(|| in_time(DEVICE_START, move || open_call(call_tx)).map_err(|e| warn(emit, format!("The call audio did not start: {e}"))).ok()).flatten();
  emit(json!({ "type": "started", "mic": mic.is_some(), "system": call.is_some() }));
  let levels = Arc::new(Levels::default());
  let heard_mic = Arc::new(AtomicBool::new(false));
  let heard_call = Arc::new(AtomicBool::new(false));
  let mut readers = Vec::new();
  for (rx, source, on, open) in [(mic_rx, Source::Mic, heard_mic.clone(), mic.is_some()), (call_rx, Source::System, heard_call.clone(), call.is_some())] {
    if !open {
      continue;
    }
    let (levels, stop, emit) = (levels.clone(), stop.clone(), emit.clone());
    readers.push(std::thread::spawn(move || {
      while let Some(chunk) = next(&rx, &stop) {
        let loud = level(&chunk);
        levels.hear(source, loud);
        // The call is heard at its first sound (a refused permission is pure silence); the
        // microphone only at a voice, since its noise floor is never silent.
        let now = if source == Source::Mic { loud >= MIC_HEARD_LEVEL } else { chunk.iter().any(|s| *s != 0.0) };
        if now && !on.swap(true, Ordering::SeqCst) {
          emit(json!({ "type": "heard", "source": source.as_str() }));
        }
      }
    }));
  }
  let started = std::time::Instant::now();
  while started.elapsed() < duration && !stop.load(Ordering::SeqCst) {
    std::thread::sleep(LEVEL_EVERY);
    let (m, c) = levels.take();
    let round = |v: f32| (v * 100.0).round() / 100.0;
    emit(json!({ "type": "level", "mic": round(m), "system": round(c) }));
  }
  drop(mic);
  drop(call);
  stop.store(true, Ordering::SeqCst);
  readers.into_iter().for_each(|r| {
    let _ = r.join();
  });
  emit(json!({ "type": "checked", "mic": heard_mic.load(Ordering::SeqCst), "system": heard_call.load(Ordering::SeqCst) }));
  Ok(())
}

/// Returns on a `stop` line or at the end of the input.
pub fn wait_for_stop(input: impl BufRead) {
  for line in input.lines() {
    match line {
      Ok(line) if line.trim() == "stop" => return,
      Ok(_) => continue,
      Err(_) => return,
    }
  }
}

pub fn run_file(wav: &Path, model: &Path, emit: &Emit) -> Result<(), String> {
  emit(json!({ "type": "preparing" }));
  let engine = Engine::load(model, emit.clone())?;
  emit(json!({ "type": "started", "mic": true, "system": false, "transcribing": true }));
  transcribe_wav(&engine, wav, Source::Mic)?;
  engine.finish();
  let seconds = audio::read_wav(wav).map_err(|e| e.to_string())?.len() as f64 / RATE as f64;
  emit(json!({ "type": "stopped", "audio": null, "seconds": seconds, "transcribed": true }));
  Ok(())
}

fn warn(emit: &Emit, message: String) {
  emit(json!({ "type": "warning", "message": message }));
}

/// The next chunk; None once the device is gone or, after a stop, nothing is left.
pub(super) fn next(rx: &Receiver<Vec<f32>>, stop: &AtomicBool) -> Option<Vec<f32>> {
  loop {
    match rx.recv_timeout(Duration::from_millis(100)) {
      Ok(chunk) => return Some(chunk),
      Err(RecvTimeoutError::Disconnected) => return None,
      Err(RecvTimeoutError::Timeout) if stop.load(Ordering::SeqCst) => return None,
      Err(RecvTimeoutError::Timeout) => continue,
    }
  }
}

/// Says `heard` at a source's first real sound: a refused permission gives silence, not an error.
pub(super) fn heard(already: bool, chunk: &[f32], source: Source, emit: &Emit) -> bool {
  if !already && chunk.iter().any(|s| *s != 0.0) {
    emit(json!({ "type": "heard", "source": source.as_str() }));
    return true;
  }
  already
}

struct Worker {
  rx: Receiver<Vec<f32>>,
  wav: WavWriter,
  listener: Option<Listener>,
  source: Source,
  levels: Arc<Levels>,
  stop: Arc<AtomicBool>,
  emit: Emit,
}

impl Worker {
  fn keep(&mut self, samples: &[f32]) -> Result<(), String> {
    if !samples.is_empty() {
      self.levels.hear(self.source, level(samples));
    }
    self.wav.write(samples).map_err(|e| e.to_string())?;
    if let Some(listener) = &mut self.listener {
      listener.feed(samples);
    }
    Ok(())
  }

  fn end(mut self) -> Result<(), String> {
    if let Some(listener) = &mut self.listener {
      listener.flush();
    }
    self.wav.finish().map(|_| ()).map_err(|e| e.to_string())
  }

  /// The call: kept, transcribed, and offered to the microphone's echo canceller.
  fn call(mut self, reference: Reference) -> Result<(), String> {
    let mut said = false;
    let (started, mut written) = (std::time::Instant::now(), 0u64);
    while let Some(chunk) = next(&self.rx, &self.stop) {
      said = heard(said, &chunk, Source::System, &self.emit);
      let gap = missing_samples(started.elapsed(), written, chunk.len());
      if gap > 0 {
        self.keep(&vec![0.0; gap])?;
      }
      written += (gap + chunk.len()) as u64;
      if let Ok(mut queue) = reference.lock() {
        queue.extend(&chunk);
        let extra = queue.len().saturating_sub(RATE as usize);
        queue.drain(..extra);
      }
      self.keep(&chunk)?;
    }
    self.end()
  }

  /// The microphone, with the call taken out of it 10 ms at a time when there is a call.
  fn mic(mut self, reference: Option<Reference>) -> Result<(), String> {
    let mut said = false;
    let mut cleaner = MicCleaner::new();
    while let Some(chunk) = next(&self.rx, &self.stop) {
      said = heard(said, &chunk, Source::Mic, &self.emit);
      let clean = cleaner.clean(&chunk, reference.as_ref());
      self.keep(&clean)?;
    }
    self.end()
  }
}

/// Call audio kept ahead of the microphone's frames. The call is opened first, so its queue starts
/// with a head start; a reference older than the speakers-to-microphone delay (25–60 ms on a
/// laptop) comes after its own echo, which no canceller can take out — keep only the newest.
const LEAD_FRAMES: usize = 2;

/// The microphone's processing, fed whole 10 ms frames: the call taken out when there is one, and
/// the level brought up either way.
pub(super) struct MicCleaner {
  processor: MicProcessor,
  pending: Vec<f32>,
}

impl MicCleaner {
  pub(super) fn new() -> Self {
    Self { processor: MicProcessor::new(), pending: Vec::new() }
  }

  /// The whole frames of what has come so far, each with the call taken out and levelled.
  pub(super) fn clean(&mut self, chunk: &[f32], reference: Option<&Reference>) -> Vec<f32> {
    self.pending.extend_from_slice(chunk);
    let whole = self.pending.len() / FRAME * FRAME;
    if let Some(Ok(mut queue)) = reference.map(|r| r.lock()) {
      let extra = queue.len().saturating_sub(whole + LEAD_FRAMES * FRAME);
      queue.drain(..extra);
    }
    let clean = self.pending[..whole]
      .chunks_exact(FRAME)
      .flat_map(|frame| {
        let frame: [f32; FRAME] = frame.try_into().unwrap_or([0.0; FRAME]);
        self.processor.process(&frame, &reference.map_or([0.0; FRAME], call_frame))
      })
      .collect();
    self.pending.drain(..whole);
    clean
  }
}

/// 10 ms of the call, as far as it has come; silence when it is behind.
fn call_frame(reference: &Reference) -> [f32; FRAME] {
  let mut frame = [0.0; FRAME];
  if let Ok(mut queue) = reference.lock() {
    let n = FRAME.min(queue.len());
    for (out, sample) in frame.iter_mut().zip(queue.drain(..n)) {
      *out = sample;
    }
  }
  frame
}

/// Transcribes the recorded sources once the recording is over (the model came during it).
fn transcribe_after(model_dir: &Path, wavs: &[(PathBuf, Source)], emit: &Emit) -> bool {
  let engine = match Engine::load(model_dir, emit.clone()) {
    Ok(engine) => engine,
    Err(message) => {
      warn(emit, message);
      return false;
    }
  };
  for (wav, source) in wavs.iter().filter(|(wav, _)| wav.exists()) {
    if let Err(message) = transcribe_wav(&engine, wav, *source) {
      warn(emit, message);
    }
  }
  engine.finish();
  true
}

/// A device has this long to start; past it the recording goes on without it.
pub(super) const DEVICE_START: Duration = Duration::from_secs(10);

/// Runs `open` on its own thread and gives up after `limit`: Core Audio can wait forever for a
/// device to start. A device that starts after all is dropped with the channel, so it stops again.
pub(super) fn in_time<T: Send + 'static>(limit: Duration, open: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
  let (tx, rx) = mpsc::channel();
  std::thread::spawn(move || {
    let _ = tx.send(open());
  });
  match rx.recv_timeout(limit) {
    Ok(result) => result,
    Err(RecvTimeoutError::Timeout) => Err("it took too long".into()),
    Err(RecvTimeoutError::Disconnected) => Err("it stopped while starting".into()),
  }
}

fn record(out: &Path, model_dir: &Path, emit: &Emit) -> Result<(), String> {
  std::fs::create_dir_all(out).map_err(|e| e.to_string())?;
  emit(json!({ "type": "preparing" }));
  let engine = match model::is_ready(model_dir).then(|| Engine::load(model_dir, emit.clone())) {
    Some(Ok(engine)) => Some(engine),
    Some(Err(message)) => {
      warn(emit, message);
      None
    }
    None => None,
  };
  let stop = Arc::new(AtomicBool::new(false));
  let device_error = |what: &'static str| -> Box<dyn Fn(String) + Send> {
    let emit = emit.clone();
    Box::new(move |e| warn(&emit, format!("{what}: {e}")))
  };

  // The microphone first: starting it from idle after the call's tap is up can wait on Core Audio
  // forever (macOS 26, built-in microphone with no other app using it).
  let (mic_tx, mic_rx) = mpsc::channel();
  let on_mic_error = device_error("The microphone stopped");
  let mic = in_time(DEVICE_START, move || capture::open_mic(mic_tx, on_mic_error)).map_err(|e| warn(emit, format!("The microphone did not start: {e}"))).ok();
  let (call_tx, call_rx) = mpsc::channel();
  let on_call_error = device_error("The call audio stopped");
  let call = in_time(DEVICE_START, move || capture::open_call(call_tx, on_call_error)).map_err(|e| warn(emit, format!("The call audio did not start: {e}"))).ok();
  if mic.is_none() && call.is_none() {
    return Err("Annoto can't hear the microphone or the call".into());
  }

  let (mic_wav, call_wav) = (out.join("mic.wav"), out.join("system.wav"));
  let levels = Arc::new(Levels::default());
  let worker = |rx, wav: &Path, source| -> Result<Worker, String> {
    Ok(Worker {
      rx,
      wav: WavWriter::create(wav).map_err(|e| e.to_string())?,
      listener: engine.as_ref().map(|e| e.listener(source, true)).transpose()?,
      source,
      levels: levels.clone(),
      stop: stop.clone(),
      emit: emit.clone(),
    })
  };
  // Before the workers: a call already playing says `heard` as soon as its worker runs.
  emit(json!({ "type": "started", "mic": mic.is_some(), "system": call.is_some(), "transcribing": engine.is_some() }));
  let reference: Reference = Arc::default();
  let mut workers = Vec::new();
  if call.is_some() {
    let w = worker(call_rx, &call_wav, Source::System)?;
    let r = reference.clone();
    workers.push(std::thread::spawn(move || w.call(r)));
  }
  if mic.is_some() {
    let w = worker(mic_rx, &mic_wav, Source::Mic)?;
    let r = call.is_some().then(|| reference.clone());
    workers.push(std::thread::spawn(move || w.mic(r)));
  }
  let meters = {
    let (levels, stop, emit) = (levels.clone(), stop.clone(), emit.clone());
    std::thread::spawn(move || {
      while !stop.load(Ordering::SeqCst) {
        std::thread::sleep(LEVEL_EVERY);
        let (mic, system) = levels.take();
        let round = |v: f32| (v * 100.0).round() / 100.0;
        emit(json!({ "type": "level", "mic": round(mic), "system": round(system) }));
      }
    })
  };

  wait_for_stop(std::io::stdin().lock());
  drop(mic);
  drop(call);
  stop.store(true, Ordering::SeqCst);
  let _ = meters.join();
  for result in workers.into_iter().map(|w| w.join()) {
    match result {
      Ok(Err(message)) => warn(emit, message),
      Err(_) => warn(emit, "A recording thread failed".into()),
      Ok(Ok(())) => {}
    }
  }
  let sources = [(mic_wav.clone(), Source::Mic), (call_wav.clone(), Source::System)];
  let transcribed = match engine {
    Some(engine) => {
      engine.finish();
      true
    }
    None => model::is_ready(model_dir) && transcribe_after(model_dir, &sources, emit),
  };
  let file = out.join("meeting.webm");
  let (audio, seconds, peaks) = match audio::encode_webm(&[mic_wav.clone(), call_wav.clone()], &file) {
    Ok(made) => (json!(file.to_string_lossy()), made.seconds, json!(made.peaks.iter().map(|p| (f64::from(*p) * 100.0).round() / 100.0).collect::<Vec<_>>())),
    Err(message) => {
      warn(emit, message);
      (Value::Null, 0.0, Value::Null)
    }
  };
  let _ = std::fs::remove_file(&mic_wav);
  let _ = std::fs::remove_file(&call_wav);
  emit(json!({ "type": "stopped", "audio": audio, "seconds": seconds, "transcribed": transcribed, "peaks": peaks }));
  Ok(())
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn a_check_request_is_read_from_the_arguments() {
    let args = |s: &str| s.split(' ').map(String::from).collect::<Vec<_>>();
    assert_eq!(check_request(&args("--listen --check 5 --sources both")), Some((Duration::from_secs(5), true, true)));
    assert_eq!(check_request(&args("--listen --check 1 --sources call")), Some((Duration::from_secs(1), false, true)));
    assert_eq!(check_request(&args("--listen --check 1 --sources mic")), Some((Duration::from_secs(1), true, false)));
    assert_eq!(check_request(&args("--listen --out x --model y")), None);
  }

  #[test]
  fn speech_counts_as_heard_and_room_noise_does_not() {
    assert!(level(&[0.05f32; 1600]) >= MIC_HEARD_LEVEL); // about −26 dBFS
    assert!(level(&[0.003f32; 1600]) < MIC_HEARD_LEVEL); // about −50 dBFS
  }

  #[test]
  fn a_check_without_a_device_says_so_and_ends() {
    let lines = Arc::new(Mutex::new(Vec::<Value>::new()));
    let seen = lines.clone();
    let emit: Emit = Arc::new(move |l| seen.lock().unwrap().push(l));
    let none = |_: mpsc::Sender<Vec<f32>>| Err::<capture::Capture, String>("No microphone".to_string());
    let stop = Arc::new(AtomicBool::new(false));
    assert!(check_with(Duration::from_millis(200), true, true, none, none, stop, &emit).is_ok());
    let lines = lines.lock().unwrap();
    assert!(lines.contains(&json!({ "type": "started", "mic": false, "system": false })));
    assert_eq!(lines.last(), Some(&json!({ "type": "checked", "mic": false, "system": false })));
  }

  #[test]
  fn a_device_that_does_not_start_in_time_is_given_up() {
    let slow = in_time(Duration::from_millis(50), || {
      std::thread::sleep(Duration::from_secs(2));
      Ok(1)
    });
    assert_eq!(slow.unwrap_err(), "it took too long");
    assert_eq!(in_time(Duration::from_secs(2), || Ok(2)), Ok(2));
    assert_eq!(in_time(Duration::from_secs(2), || Err::<u8, _>("No microphone".to_string())), Err("No microphone".into()));
  }
  use std::io::Cursor;
  use std::sync::Mutex;

  fn rms(s: &[f32]) -> f32 {
    (s.iter().map(|x| x * x).sum::<f32>() / s.len() as f32).sqrt()
  }

  #[test]
  fn the_echo_is_cancelled_when_the_call_started_first() {
    // The call device opens 200 ms before the microphone; the speakers' echo reaches the mic 40 ms
    // late. The call is bursts of noise switched on and off like speech: steady noise would let
    // the canceller's suppressor pass even with a misaligned reference.
    let (mut seed, mut smooth, mut left, mut gain) = (1u32, 0.0f32, 0usize, 0.0f32);
    let call: Vec<f32> = (0..16_000 * 8 + 3_200)
      .map(|_| {
        seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        smooth = 0.6 * smooth + 0.4 * ((seed >> 8) as f32 / (1 << 24) as f32 - 0.5);
        if left == 0 {
          left = 1_280 + (seed >> 20) as usize % 2_560;
          gain = if (seed >> 12) & 1 == 1 { 1.0 } else { 0.03 };
        }
        left -= 1;
        smooth * gain
      })
      .collect();
    let head_start = 3_200;
    let reference: Reference = Arc::default();
    reference.lock().unwrap().extend(&call[..head_start]);
    let mut cleaner = MicCleaner::new();
    let (mut heard, mut cleaned) = (Vec::new(), Vec::new());
    for t in (head_start..call.len() - FRAME).step_by(FRAME) {
      reference.lock().unwrap().extend(&call[t..t + FRAME]);
      let mic: Vec<f32> = (t..t + FRAME).map(|i| 0.5 * call[i - 640]).collect();
      cleaned.extend(cleaner.clean(&mic, Some(&reference)));
      heard.extend(mic);
    }
    let tail = heard.len() - 32_000;
    assert!(rms(&cleaned[tail..]) < 0.3 * rms(&heard[tail..]), "{} vs {}", rms(&cleaned[tail..]), rms(&heard[tail..]));
  }

  #[test]
  fn a_quiet_microphone_is_brought_up_without_a_call_too() {
    let voice: Vec<f32> = (0..16_000 * 8)
      .map(|i| {
        let t = i as f32 / 16_000.0;
        let on = if (t * 2.5) % 1.0 < 0.6 { 1.0 } else { 0.1 };
        0.004 * on * (1..8).map(|h| (std::f32::consts::TAU * 150.0 * h as f32 * t).sin() / h as f32).sum::<f32>()
      })
      .collect();
    let mut cleaner = MicCleaner::new();
    // Chunks the size a device sends, not whole frames.
    let cleaned: Vec<f32> = voice.chunks(441).flat_map(|chunk| cleaner.clean(chunk, None)).collect();
    let tail = cleaned.len() - 32_000;
    assert!(rms(&cleaned[tail..]) > 4.0 * rms(&voice[tail..]), "{} vs {}", rms(&cleaned[tail..]), rms(&voice[tail..]));
  }

  #[test]
  fn a_level_is_loudness_from_quiet_to_full() {
    assert_eq!(level(&[0.0; 160]), 0.0);
    assert_eq!(level(&[0.0005; 160]), 0.0);
    let loud: Vec<f32> = (0..160).map(|i| (i as f32 * 0.3).sin()).collect();
    assert!(level(&loud) > 0.9, "{}", level(&loud));
    let speech: Vec<f32> = loud.iter().map(|s| s * 0.05).collect();
    assert!((0.4..0.75).contains(&level(&speech)), "{}", level(&speech));
  }

  #[test]
  fn levels_keep_the_peak_until_they_are_read() {
    let levels = Levels::default();
    levels.hear(Source::Mic, 0.8);
    levels.hear(Source::Mic, 0.2);
    levels.hear(Source::System, 0.4);
    assert_eq!(levels.take(), (0.8, 0.4));
    assert_eq!(levels.take(), (0.0, 0.0));
  }

  #[test]
  fn a_silent_call_keeps_its_place_in_time() {
    // 5 s in, 1 s written, 10 ms arriving: the 4 s nothing played become silence.
    assert_eq!(missing_samples(Duration::from_secs(5), 16_000, 160), 80_000 - 16_160);
    // A device a little behind the clock is left alone.
    assert_eq!(missing_samples(Duration::from_secs(1), 15_800, 160), 0);
  }

  struct Closed;

  impl Write for Closed {
    fn write(&mut self, _: &[u8]) -> std::io::Result<usize> {
      Err(std::io::ErrorKind::BrokenPipe.into())
    }
    fn flush(&mut self) -> std::io::Result<()> {
      Err(std::io::ErrorKind::BrokenPipe.into())
    }
  }

  #[test]
  fn a_closed_pipe_drops_the_line_without_crashing() {
    write_line(&mut Closed, &json!({ "type": "stopped" }));
  }

  #[test]
  fn stop_on_stdin_stops() {
    wait_for_stop(Cursor::new("noise\nstop\nmore\n"));
  }

  #[test]
  fn stdin_closing_stops_like_stop() {
    wait_for_stop(Cursor::new(""));
  }

  #[test]
  fn unknown_arguments_are_an_error_line() {
    assert_eq!(main(&["--nope".into()]), 1);
  }

  #[test]
  fn a_file_is_transcribed_end_to_end() {
    let Some(model) = std::env::var_os("ANNOTO_TEST_MODEL").map(PathBuf::from) else {
      eprintln!("skipped: set ANNOTO_TEST_MODEL to the model folder");
      return;
    };
    if !cfg!(target_os = "macos") {
      return;
    }
    let dir = std::env::temp_dir().join(format!("annoto-recorder-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let (aiff, wav) = (dir.join("s.aiff"), dir.join("s.wav"));
    assert!(std::process::Command::new("say").args(["-v", "Samantha", "-o"]).arg(&aiff).arg("The samples ship on Friday.").status().unwrap().success());
    assert!(std::process::Command::new("afconvert").args(["-f", "WAVE", "-d", "LEI16@16000", "-c", "1"]).arg(&aiff).arg(&wav).status().unwrap().success());
    let lines: Arc<Mutex<Vec<Value>>> = Arc::default();
    let sink = lines.clone();
    run_file(&wav, &model, &(Arc::new(move |v| sink.lock().unwrap().push(v)) as Emit)).unwrap();
    let lines = lines.lock().unwrap();
    let kinds: Vec<&str> = lines.iter().map(|l| l["type"].as_str().unwrap()).collect();
    assert_eq!(kinds.first(), Some(&"preparing"));
    assert_eq!(kinds.get(1), Some(&"started"));
    assert!(kinds.contains(&"text"), "{kinds:?}");
    let last = lines.last().unwrap();
    assert_eq!((last["type"].as_str(), last["transcribed"].as_bool()), (Some("stopped"), Some(true)));
    let said: String = lines.iter().filter_map(|l| l["text"].as_str()).collect();
    assert!(said.to_lowercase().contains("friday"), "{said}");
  }
}
