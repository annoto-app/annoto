//! The microphone's processing (meeting recording spec §3), WebRTC's through sonora: AEC3 takes the
//! call out of the microphone — the others coming out of laptop speakers are not transcribed as You —
//! and AGC2 brings a quiet microphone up to the call's level, for the recording and the transcript.

use sonora::config::{AdaptiveDigital, EchoCanceller as Aec3, GainController2};
use sonora::{AudioProcessing, Config, StreamConfig};

/// 10 ms at 16 kHz, the canceller's frame.
pub const FRAME: usize = 160;

pub struct MicProcessor {
  apm: AudioProcessing,
  render: [f32; FRAME],
}

impl MicProcessor {
  pub fn new() -> Self {
    let gain = GainController2 { adaptive_digital: Some(AdaptiveDigital::default()), ..Default::default() };
    let apm = AudioProcessing::builder()
      .config(Config { echo_canceller: Some(Aec3::default()), gain_controller2: Some(gain), ..Default::default() })
      .capture_config(StreamConfig::new(16_000, 1))
      .render_config(StreamConfig::new(16_000, 1))
      .build();
    Self { apm, render: [0.0; FRAME] }
  }

  /// The microphone frame with the call frame taken out (silence when there is no call), levelled.
  pub fn process(&mut self, mic: &[f32; FRAME], call: &[f32; FRAME]) -> [f32; FRAME] {
    let mut out = [0.0; FRAME];
    // Errors only come from frames of the wrong shape, which FRAME rules out; the raw mic is the fallback.
    if self.apm.process_render_f32(&[call], &mut [&mut self.render]).is_err() || self.apm.process_capture_f32(&[mic], &mut [&mut out]).is_err() {
      return *mic;
    }
    out
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  fn rms(s: &[f32]) -> f32 {
    (s.iter().map(|x| x * x).sum::<f32>() / s.len() as f32).sqrt()
  }

  #[test]
  fn the_call_is_taken_out_of_the_microphone() {
    // Broadband noise as the call; the microphone hears it 40 ms later at half volume.
    let mut seed = 1u32;
    let mut smooth = 0.0f32;
    let call: Vec<f32> = (0..16_000 * 6)
      .map(|_| {
        seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        smooth = 0.6 * smooth + 0.4 * ((seed >> 8) as f32 / (1 << 24) as f32 - 0.5);
        smooth
      })
      .collect();
    let mic: Vec<f32> = (0..call.len()).map(|i| if i >= 640 { 0.5 * call[i - 640] } else { 0.0 }).collect();
    let mut aec = MicProcessor::new();
    let mut out = Vec::new();
    for (m, c) in mic.chunks_exact(FRAME).zip(call.chunks_exact(FRAME)) {
      out.extend(aec.process(m.try_into().unwrap(), c.try_into().unwrap()));
    }
    let tail = out.len() - 32_000;
    assert!(rms(&out[tail..]) < 0.3 * rms(&mic[tail..]), "{} vs {}", rms(&out[tail..]), rms(&mic[tail..]));
  }

  #[test]
  fn a_quiet_voice_comes_out_louder() {
    // A 150 Hz buzz with harmonics in syllables, about −49 dBFS (a laptop mic at arm's length), no call.
    let voice: Vec<f32> = (0..16_000 * 8)
      .map(|i| {
        let t = i as f32 / 16_000.0;
        let on = if (t * 2.5) % 1.0 < 0.6 { 1.0 } else { 0.1 };
        let buzz: f32 = (1..8).map(|h| (std::f32::consts::TAU * 150.0 * h as f32 * t).sin() / h as f32).sum();
        0.004 * on * buzz
      })
      .collect();
    let mut mic = MicProcessor::new();
    let out: Vec<f32> = voice.chunks_exact(FRAME).flat_map(|m| mic.process(m.try_into().unwrap(), &[0.0; FRAME])).collect();
    let tail = out.len() - 32_000;
    assert!(rms(&out[tail..]) > 4.0 * rms(&voice[tail..]), "{} vs {}", rms(&out[tail..]), rms(&voice[tail..]));
  }
}
