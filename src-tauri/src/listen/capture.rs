//! The two sources through cpal (meeting recording spec §3), each delivered as 16 kHz mono chunks
//! on a channel: the microphone is the default input; the call is what the computer plays — a
//! Core Audio tap on macOS, WASAPI loopback of the default output on Windows, the default output's
//! `.monitor` source on Linux.

use std::sync::mpsc::Sender;

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{Device, FromSample, SampleFormat, SizedSample, Stream, SupportedStreamConfig};

use super::audio::ToMono16k;

/// A running source; dropping it stops the device.
pub struct Capture {
  // Fields drop in order: the stream stops reading the call device before the tap behind it goes.
  _stream: Stream,
  #[cfg(target_os = "macos")]
  _tap: Option<super::tap::SystemTap>,
}

type OnError = Box<dyn Fn(String) + Send + 'static>;

/// A buffer under- or overrun is a glitch the stream goes on after (one comes as an idle microphone
/// wakes): saying the device stopped would be wrong.
fn worth_telling(e: &cpal::Error) -> bool {
  e.kind() != cpal::ErrorKind::Xrun
}

fn build<T>(device: &Device, config: &SupportedStreamConfig, tx: Sender<Vec<f32>>, on_error: OnError) -> Result<Stream, String>
where
  T: SizedSample,
  f32: FromSample<T>,
{
  let mut convert = ToMono16k::new(config.sample_rate(), config.channels())?;
  device
    .build_input_stream::<T, _, _>(
      config.config(),
      move |data: &[T], _| {
        let samples: Vec<f32> = data.iter().map(|s| f32::from_sample_(*s)).collect();
        let out = convert.push(&samples);
        if !out.is_empty() {
          let _ = tx.send(out);
        }
      },
      move |e| {
        if worth_telling(&e) {
          on_error(e.to_string());
        }
      },
      None,
    )
    .map_err(|e| e.to_string())
}

fn open(device: &Device, config: SupportedStreamConfig, tx: Sender<Vec<f32>>, on_error: OnError) -> Result<Stream, String> {
  let stream = match config.sample_format() {
    SampleFormat::F32 => build::<f32>(device, &config, tx, on_error),
    SampleFormat::I16 => build::<i16>(device, &config, tx, on_error),
    SampleFormat::I32 => build::<i32>(device, &config, tx, on_error),
    SampleFormat::U16 => build::<u16>(device, &config, tx, on_error),
    other => Err(format!("Unsupported sample format {other}")),
  }?;
  stream.play().map_err(|e| e.to_string())?;
  Ok(stream)
}

pub fn open_mic(tx: Sender<Vec<f32>>, on_error: OnError) -> Result<Capture, String> {
  let device = cpal::default_host().default_input_device().ok_or("No microphone")?;
  let config = device.default_input_config().map_err(|e| e.to_string())?;
  Ok(Capture {
    _stream: open(&device, config, tx, on_error)?,
    #[cfg(target_os = "macos")]
    _tap: None,
  })
}

/// The input device whose cpal id is `id`; a new aggregate device can take a moment to show.
#[cfg(any(target_os = "macos", target_os = "linux"))]
fn input_named(host: &cpal::Host, matches: impl Fn(&str) -> bool) -> Option<Device> {
  for _ in 0..20 {
    let found = host.input_devices().ok()?.find(|d| d.id().is_ok_and(|id| matches(id.id())));
    if found.is_some() {
      return found;
    }
    std::thread::sleep(std::time::Duration::from_millis(100));
  }
  None
}

#[cfg(target_os = "macos")]
pub fn open_call(tx: Sender<Vec<f32>>, on_error: OnError) -> Result<Capture, String> {
  let tap = super::tap::SystemTap::create()?;
  let device = input_named(&cpal::default_host(), |id| id == tap.uid).ok_or("The call device did not appear")?;
  let config = device.default_input_config().map_err(|e| e.to_string())?;
  Ok(Capture { _stream: open(&device, config, tx, on_error)?, _tap: Some(tap) })
}

#[cfg(target_os = "windows")]
pub fn open_call(tx: Sender<Vec<f32>>, on_error: OnError) -> Result<Capture, String> {
  // WASAPI: an input stream on an output device records what it plays.
  let device = cpal::default_host().default_output_device().ok_or("No speakers")?;
  let config = device.default_output_config().map_err(|e| e.to_string())?;
  Ok(Capture { _stream: open(&device, config, tx, on_error)? })
}

#[cfg(target_os = "linux")]
pub fn open_call(tx: Sender<Vec<f32>>, on_error: OnError) -> Result<Capture, String> {
  let host = cpal::default_host();
  let sink = host.default_output_device().and_then(|d| d.id().ok()).map(|id| format!("{}.monitor", id.id()));
  let device = input_named(&host, |id| sink.as_deref().map_or(id.ends_with(".monitor"), |s| id == s)).ok_or("No monitor of the speakers (PulseAudio or PipeWire)")?;
  let config = device.default_input_config().map_err(|e| e.to_string())?;
  Ok(Capture { _stream: open(&device, config, tx, on_error)? })
}

#[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
pub fn open_call(_tx: Sender<Vec<f32>>, _on_error: OnError) -> Result<Capture, String> {
  Err("Recording the call is not available here".into())
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn a_glitch_is_not_a_device_that_stopped() {
    assert!(!worth_telling(&cpal::Error::new(cpal::ErrorKind::Xrun)));
    assert!(worth_telling(&cpal::Error::new(cpal::ErrorKind::DeviceNotAvailable)));
  }
}
