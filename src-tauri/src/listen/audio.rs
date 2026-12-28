//! Audio inside the recorder (meeting recording spec §3): 16 kHz mono throughout, 16-bit WAV files
//! while recording, and the note's audio as Opus 24 kbit/s in WebM, both sources mixed.

use std::fs::File;
use std::io::{self, BufReader, BufWriter, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};

use sherpa_onnx::LinearResampler;
use unsafe_libopus::{
  opus_encode_float, opus_encoder_create, opus_encoder_ctl, opus_encoder_destroy, OpusEncoder, OPUS_APPLICATION_VOIP, OPUS_GET_LOOKAHEAD_REQUEST, OPUS_OK,
  OPUS_SET_BITRATE_REQUEST,
};
use webm::mux::{AudioCodecId, SegmentBuilder, Writer};

pub const RATE: u32 = 16_000;
/// 20 ms at 16 kHz: one Opus packet.
const OPUS_FRAME: usize = 320;
const BITRATE: i32 = 24_000;

fn wav_header(data_bytes: u32) -> Vec<u8> {
  let mut h = Vec::with_capacity(44);
  h.extend(b"RIFF");
  h.extend((36 + data_bytes).to_le_bytes());
  h.extend(b"WAVEfmt ");
  h.extend(16u32.to_le_bytes());
  h.extend(1u16.to_le_bytes()); // PCM
  h.extend(1u16.to_le_bytes()); // mono
  h.extend(RATE.to_le_bytes());
  h.extend((RATE * 2).to_le_bytes());
  h.extend(2u16.to_le_bytes());
  h.extend(16u16.to_le_bytes());
  h.extend(b"data");
  h.extend(data_bytes.to_le_bytes());
  h
}

/// A 16 kHz mono 16-bit WAV, written as it comes; its sizes are filled in by `finish`.
pub struct WavWriter {
  out: BufWriter<File>,
  samples: u64,
}

impl WavWriter {
  pub fn create(path: &Path) -> io::Result<Self> {
    let mut out = BufWriter::new(File::create(path)?);
    out.write_all(&wav_header(0))?;
    Ok(Self { out, samples: 0 })
  }

  pub fn write(&mut self, samples: &[f32]) -> io::Result<()> {
    let bytes: Vec<u8> = samples.iter().flat_map(|s| ((s.clamp(-1.0, 1.0) * 32767.0) as i16).to_le_bytes()).collect();
    self.samples += samples.len() as u64;
    self.out.write_all(&bytes)
  }

  pub fn finish(mut self) -> io::Result<u64> {
    let data = u32::try_from(self.samples * 2).map_err(|_| io::Error::other("The recording is too long for a WAV file"))?;
    self.out.seek(SeekFrom::Start(0))?;
    self.out.write_all(&wav_header(data))?;
    self.out.flush()?;
    Ok(self.samples)
  }
}

/// Reads a 16 kHz mono 16-bit WAV in pieces, so a long recording never sits whole in memory.
pub struct WavReader {
  input: BufReader<File>,
  left: u64,
}

impl WavReader {
  pub fn open(path: &Path) -> io::Result<Self> {
    let bad = |why: &str| io::Error::new(io::ErrorKind::InvalidData, format!("{}: {why}", path.display()));
    let mut input = BufReader::new(File::open(path)?);
    let mut riff = [0u8; 12];
    input.read_exact(&mut riff)?;
    if &riff[..4] != b"RIFF" || &riff[8..] != b"WAVE" {
      return Err(bad("not a WAV file"));
    }
    loop {
      let mut chunk = [0u8; 8];
      input.read_exact(&mut chunk)?;
      let size = u32::from_le_bytes([chunk[4], chunk[5], chunk[6], chunk[7]]) as u64;
      match &chunk[..4] {
        b"data" => return Ok(Self { input, left: size }),
        b"fmt " => {
          let mut fmt = vec![0u8; size as usize];
          input.read_exact(&mut fmt)?;
          let (channels, rate, bits) = (u16::from_le_bytes([fmt[2], fmt[3]]), u32::from_le_bytes([fmt[4], fmt[5], fmt[6], fmt[7]]), u16::from_le_bytes([fmt[14], fmt[15]]));
          if (channels, rate, bits) != (1, RATE, 16) {
            return Err(bad("not 16 kHz mono 16-bit"));
          }
        }
        _ => input.seek_relative((size + size % 2) as i64)?,
      }
    }
  }

  /// Fills `buf` from the file; 0 at the end.
  pub fn read(&mut self, buf: &mut [f32]) -> io::Result<usize> {
    let n = (buf.len() as u64).min(self.left / 2) as usize;
    let mut bytes = vec![0u8; n * 2];
    self.input.read_exact(&mut bytes)?;
    for (out, pair) in buf.iter_mut().zip(bytes.chunks_exact(2)) {
      *out = i16::from_le_bytes([pair[0], pair[1]]) as f32 / 32768.0;
    }
    self.left -= n as u64 * 2;
    Ok(n)
  }
}

pub fn read_wav(path: &Path) -> io::Result<Vec<f32>> {
  let mut reader = WavReader::open(path)?;
  let mut samples = vec![0.0; (reader.left / 2) as usize];
  let n = reader.read(&mut samples)?;
  samples.truncate(n);
  Ok(samples)
}

/// libopus' encoder, freed when dropped.
struct Opus(*mut OpusEncoder);

impl Opus {
  fn new() -> Result<Self, String> {
    let mut error = 0;
    // SAFETY: creates an encoder for 16 kHz mono; the pointer is checked before use and owned here.
    let encoder = unsafe { opus_encoder_create(RATE as i32, 1, OPUS_APPLICATION_VOIP, &mut error) };
    if error != OPUS_OK || encoder.is_null() {
      return Err(format!("Could not start the audio encoder ({error})"));
    }
    // SAFETY: `encoder` is a live encoder; the request takes one i32.
    unsafe { opus_encoder_ctl!(encoder, OPUS_SET_BITRATE_REQUEST, BITRATE) };
    Ok(Self(encoder))
  }

  /// Samples (at 48 kHz, as Ogg and WebM count them) a player drops from the start.
  fn pre_skip(&self) -> u16 {
    let mut lookahead = 0i32;
    // SAFETY: a live encoder; the request writes one i32 through the pointer.
    unsafe { opus_encoder_ctl!(self.0, OPUS_GET_LOOKAHEAD_REQUEST, &mut lookahead) };
    (lookahead * 3) as u16
  }

  fn encode(&self, frame: &[f32; OPUS_FRAME], packet: &mut [u8]) -> Result<usize, String> {
    // SAFETY: a live encoder, a full 20 ms frame, and `packet.len()` bytes to write into.
    let n = unsafe { opus_encode_float(self.0, frame.as_ptr(), OPUS_FRAME as i32, packet.as_mut_ptr(), packet.len() as i32) };
    usize::try_from(n).map_err(|_| format!("The audio encoder failed ({n})"))
  }
}

impl Drop for Opus {
  fn drop(&mut self) {
    // SAFETY: created by `opus_encoder_create`, destroyed once.
    unsafe { opus_encoder_destroy(self.0) }
  }
}

/// RFC 7845's identification header, which WebM keeps as the track's codec data.
fn opus_head(pre_skip: u16) -> Vec<u8> {
  let mut head = b"OpusHead".to_vec();
  head.extend([1, 1]); // version, channels
  head.extend(pre_skip.to_le_bytes());
  head.extend(RATE.to_le_bytes());
  head.extend(0i16.to_le_bytes()); // gain
  head.push(0); // mapping family
  head
}

/// What the mix brings each source's speech to: the median loudness of its sounding 50 ms, in dBFS.
/// A call comes in far louder than a laptop's microphone; without this the person is barely heard.
const MIX_LEVEL_DB: f32 = -22.0;
/// The most a source is turned up or down in the mix.
const MAX_MIX_GAIN_DB: f32 = 20.0;
/// Quieter than this, 50 ms is a pause or room noise, not speech.
const SOUND_FLOOR_DB: f32 = -50.0;
/// 50 ms at 16 kHz.
const LEVEL_WINDOW: usize = 800;
/// Less sound than this (1 s) is too little to judge a level by.
const MIN_SOUND_WINDOWS: usize = 20;

/// The gain that brings a source's speech to `MIX_LEVEL_DB`; 1 when it holds barely any sound.
fn source_gain(path: &Path) -> io::Result<f32> {
  let mut reader = WavReader::open(path)?;
  let mut window = [0f32; LEVEL_WINDOW];
  let mut sound = Vec::new();
  loop {
    let n = reader.read(&mut window)?;
    if n == 0 {
      break;
    }
    let db = 10.0 * (window[..n].iter().map(|s| s * s).sum::<f32>() / n as f32).max(1e-12).log10();
    if db > SOUND_FLOOR_DB {
      sound.push(db);
    }
  }
  if sound.len() < MIN_SOUND_WINDOWS {
    return Ok(1.0);
  }
  sound.sort_by(f32::total_cmp);
  let gain_db = (MIX_LEVEL_DB - sound[sound.len() / 2]).clamp(-MAX_MIX_GAIN_DB, MAX_MIX_GAIN_DB);
  Ok(10f32.powf(gain_db / 20.0))
}

/// Bars of a recording's waveform (as many as the window draws: `RECORDING_BARS`).
const BARS: usize = 160;
/// A bar louder than this share of the others does not set the scale: a cough must not flatten the voices.
const LOUD_BAR: f32 = 0.95;
/// But the scale is never under this share of the loudest bar: a few words in a long silence stand out.
const LEAST_SCALE: f32 = 0.25;

/// The shape of the sound: how loud each of `n` equal stretches is on average, 0–1, from the levels of
/// its frames. The average, not the peak: over an hour every stretch holds a peak, but not as much talk.
fn shape(levels: &[f32], n: usize) -> Vec<f32> {
  if levels.is_empty() {
    return vec![0.0; n];
  }
  let bars: Vec<f32> = (0..n)
    .map(|i| {
      let from = i * levels.len() / n;
      let stretch = &levels[from..((i + 1) * levels.len() / n).max(from + 1)];
      stretch.iter().sum::<f32>() / stretch.len() as f32
    })
    .collect();
  let mut sorted = bars.clone();
  sorted.sort_by(f32::total_cmp);
  let scale = sorted[(n as f32 * LOUD_BAR) as usize].max(sorted[n - 1] * LEAST_SCALE);
  bars.iter().map(|b| if scale > 0.0 { (b / scale).min(1.0) } else { 0.0 }).collect()
}

/// The note's audio file: its length in seconds, and its waveform.
pub struct Encoded {
  pub seconds: f64,
  pub peaks: Vec<f32>,
}

/// Mixes the WAVs that exist into one Opus WebM at `out`, each brought to the same speech level.
pub fn encode_webm(sources: &[PathBuf], out: &Path) -> Result<Encoded, String> {
  let mut readers: Vec<(WavReader, f32)> = sources
    .iter()
    .filter_map(|p| Some((WavReader::open(p).ok()?, source_gain(p).ok()?)))
    .filter(|(r, _)| r.left > 0)
    .collect();
  if readers.is_empty() {
    return Err("Nothing was recorded".into());
  }
  let failed = |e: webm::mux::Error| format!("Could not write the audio file: {e}");
  let encoder = Opus::new()?;
  let file = File::create(out).map_err(|e| e.to_string())?;
  let (builder, track) = SegmentBuilder::new(Writer::new(file)).map_err(failed)?.add_audio_track(48_000, 1, AudioCodecId::Opus, None).map_err(failed)?;
  let mut segment = builder.set_codec_private(track, &opus_head(encoder.pre_skip())).map_err(failed)?.build();
  let (mut frame, mut part, mut packet) = ([0f32; OPUS_FRAME], [0f32; OPUS_FRAME], [0u8; 1500]);
  let (mut frames, mut samples, mut levels) = (0u64, 0u64, Vec::new());
  loop {
    frame.fill(0.0);
    let mut longest = 0;
    for (reader, gain) in &mut readers {
      let n = reader.read(&mut part).map_err(|e| e.to_string())?;
      frame.iter_mut().zip(&part[..n]).for_each(|(f, p)| *f += *gain * p);
      longest = longest.max(n);
    }
    if longest == 0 {
      break;
    }
    frame.iter_mut().for_each(|s| *s = s.clamp(-1.0, 1.0));
    levels.push(frame.iter().map(|s| s.abs()).sum::<f32>() / OPUS_FRAME as f32);
    let n = encoder.encode(&frame, &mut packet)?;
    segment.add_frame(track, &packet[..n], frames * 20_000_000, true).map_err(failed)?;
    frames += 1;
    samples += longest as u64;
  }
  segment.finalize(None).map_err(|_| "Could not finish the audio file".to_string())?;
  Ok(Encoded { seconds: samples as f64 / RATE as f64, peaks: shape(&levels, BARS) })
}

/// A device's interleaved samples, at its own rate, as 16 kHz mono.
pub struct ToMono16k {
  channels: usize,
  resampler: Option<LinearResampler>,
}

impl ToMono16k {
  pub fn new(rate: u32, channels: u16) -> Result<Self, String> {
    let resampler = match rate {
      RATE => None,
      _ => Some(LinearResampler::create(rate as i32, RATE as i32).ok_or(format!("Can't convert {rate} Hz audio"))?),
    };
    Ok(Self { channels: usize::from(channels.max(1)), resampler })
  }

  pub fn push(&mut self, interleaved: &[f32]) -> Vec<f32> {
    let mono: Vec<f32> = interleaved.chunks(self.channels).map(|f| f.iter().sum::<f32>() / f.len() as f32).collect();
    match &self.resampler {
      Some(resampler) => resampler.resample(&mono, false),
      None => mono,
    }
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  fn tempdir(name: &str) -> PathBuf {
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
    let dir = std::env::temp_dir().join(format!("annoto-audio-{name}-{}-{stamp}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    dir
  }

  fn sine(seconds: f32, rate: u32) -> Vec<f32> {
    (0..(seconds * rate as f32) as usize).map(|i| 0.5 * (i as f32 * 440.0 * std::f32::consts::TAU / rate as f32).sin()).collect()
  }

  fn wav(dir: &Path, name: &str, samples: &[f32]) -> PathBuf {
    let path = dir.join(name);
    let mut w = WavWriter::create(&path).unwrap();
    w.write(samples).unwrap();
    w.finish().unwrap();
    path
  }

  #[test]
  fn a_wav_reads_back_what_was_written() {
    let dir = tempdir("wav");
    let samples = sine(1.0, RATE);
    let path = dir.join("a.wav");
    let mut w = WavWriter::create(&path).unwrap();
    w.write(&samples[..7000]).unwrap();
    w.write(&samples[7000..]).unwrap();
    assert_eq!(w.finish().unwrap(), 16000);
    let back = read_wav(&path).unwrap();
    assert_eq!(back.len(), samples.len());
    assert!(back.iter().zip(&samples).all(|(a, b)| (a - b).abs() < 1e-3));
  }

  #[test]
  fn the_audio_file_is_webm_opus_of_the_right_length() {
    let dir = tempdir("webm");
    let source = wav(&dir, "mic.wav", &sine(10.0, RATE));
    let out = dir.join("meeting.webm");
    let seconds = encode_webm(&[source], &out).unwrap().seconds;
    assert!((seconds - 10.0).abs() < 0.05, "{seconds}");
    let bytes = std::fs::read(&out).unwrap();
    assert_eq!(bytes[..4], [0x1A, 0x45, 0xDF, 0xA3]);
    assert!(bytes.windows(8).any(|w| w == b"OpusHead"));
    assert!(bytes.windows(4).any(|w| w == b"webm"));
    assert!((20_000..45_000).contains(&bytes.len()), "{}", bytes.len());
  }

  #[test]
  fn one_source_alone_still_makes_the_file() {
    let dir = tempdir("one");
    let source = wav(&dir, "system.wav", &sine(3.0, RATE));
    let seconds = encode_webm(&[dir.join("mic.wav"), source], &dir.join("meeting.webm")).unwrap().seconds;
    assert!((seconds - 3.0).abs() < 0.05, "{seconds}");
  }

  #[test]
  fn the_mix_brings_a_loud_call_down_and_a_quiet_voice_up_to_one_level() {
    let dir = tempdir("gain");
    let db = |g: f32| 20.0 * g.log10();
    // A sine at 0.5 is about −9 dBFS loud; at 0.01, about −43. A pause between words stays out of the level.
    let talk = |amp: f32| -> Vec<f32> { sine(6.0, RATE).iter().enumerate().map(|(i, s)| if (i / 8000) % 3 == 2 { 0.0 } else { s * amp / 0.5 }).collect() };
    let loud = source_gain(&wav(&dir, "system.wav", &talk(0.5))).unwrap();
    let quiet = source_gain(&wav(&dir, "mic.wav", &talk(0.01))).unwrap();
    assert!((db(loud) - (MIX_LEVEL_DB + 9.0)).abs() < 1.0, "loud {}", db(loud));
    assert!((db(quiet) - (MIX_LEVEL_DB + 43.0).min(MAX_MIX_GAIN_DB)).abs() < 1.0, "quiet {}", db(quiet));
  }

  #[test]
  fn a_source_with_barely_any_sound_is_left_as_it_is() {
    let dir = tempdir("still");
    // Half a second of speech in a minute of room noise: not enough to judge a level.
    let samples: Vec<f32> = (0..RATE as usize * 60).map(|i| if i < 8000 { 0.01 * (i as f32 * 0.2).sin() } else { 0.0005 }).collect();
    assert_eq!(source_gain(&wav(&dir, "mic.wav", &samples)).unwrap(), 1.0);
  }

  #[test]
  fn the_waveform_follows_the_sound() {
    let dir = tempdir("shape");
    let samples: Vec<f32> = sine(10.0, RATE).iter().enumerate().map(|(i, s)| if i < 80_000 { 0.0 } else { *s }).collect();
    let peaks = encode_webm(&[wav(&dir, "mic.wav", &samples)], &dir.join("meeting.webm")).unwrap().peaks;
    assert_eq!(peaks.len(), BARS);
    assert!(peaks[..BARS / 2 - 1].iter().all(|p| *p < 0.05), "{peaks:?}");
    assert!(peaks[BARS / 2 + 1..].iter().all(|p| *p > 0.9), "{peaks:?}");
  }

  #[test]
  fn one_loud_noise_does_not_flatten_the_voices() {
    let levels: Vec<f32> = (0..1000).map(|i| if i == 500 { 1.0 } else if i % 100 < 50 { 0.1 } else { 0.0 }).collect();
    let bars = shape(&levels, 100);
    assert!(bars[0] > 0.3 && bars[50] == 1.0 && bars[7] == 0.0, "{bars:?}");
  }

  #[test]
  fn a_recording_shorter_than_its_bars_or_silent_still_has_them_all() {
    assert_eq!(shape(&[0.2, 0.4], 4), [0.5, 0.5, 1.0, 1.0]);
    assert_eq!(shape(&[0.0; 9], 4), [0.0; 4]);
    assert_eq!(shape(&[], 4), [0.0; 4]);
  }

  #[test]
  fn nothing_recorded_is_an_error() {
    let dir = tempdir("none");
    let err = encode_webm(&[dir.join("mic.wav"), dir.join("system.wav")], &dir.join("meeting.webm")).err().unwrap();
    assert_eq!(err, "Nothing was recorded");
  }

  #[test]
  fn to_mono_16k_keeps_time() {
    let stereo: Vec<f32> = sine(1.0, 48_000).into_iter().flat_map(|s| [s, s]).collect();
    let mut convert = ToMono16k::new(48_000, 2).unwrap();
    let out: usize = stereo.chunks(960).map(|c| convert.push(c).len()).sum();
    assert!((15_840..=16_160).contains(&out), "{out}");
    let mut convert = ToMono16k::new(44_100, 1).unwrap();
    let out: usize = sine(1.0, 44_100).chunks(441).map(|c| convert.push(c).len()).sum();
    assert!((15_840..=16_160).contains(&out), "{out}");
  }
}
