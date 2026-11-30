//! What macOS lets Annoto hear (settings spec §4): the microphone's permission, and whether call
//! audio can be asked for at all. Elsewhere there is nothing to ask: `"none"`.

/// `AVAuthorizationStatus` as a word.
pub fn mic_status_name(raw: isize) -> &'static str {
  match raw {
    3 => "granted",
    2 => "denied",
    1 => "restricted",
    _ => "undetermined",
  }
}

/// The tap of everything the computer plays needs macOS 14.6 (meeting recording spec §3).
pub fn call_capability(major: u64, minor: u64) -> &'static str {
  if (major, minor) >= (14, 6) {
    "askable"
  } else {
    "unavailable"
  }
}

#[cfg(target_os = "macos")]
#[link(name = "AVFoundation", kind = "framework")]
extern "C" {}

/// The microphone's permission for Annoto, without asking.
#[cfg(target_os = "macos")]
pub fn mic() -> &'static str {
  use objc2::runtime::AnyClass;
  use objc2_foundation::NSString;
  let Some(class) = AnyClass::get(c"AVCaptureDevice") else { return "undetermined" };
  let audio = NSString::from_str("soun"); // AVMediaTypeAudio
  // SAFETY: +[AVCaptureDevice authorizationStatusForMediaType:] takes an NSString and returns an NSInteger.
  let raw: isize = unsafe { objc2::msg_send![class, authorizationStatusForMediaType: &*audio] };
  mic_status_name(raw)
}

#[cfg(not(target_os = "macos"))]
pub fn mic() -> &'static str {
  "none"
}

/// Whether call audio can be asked for on this macOS.
#[cfg(target_os = "macos")]
pub fn call() -> &'static str {
  let version = objc2_foundation::NSProcessInfo::processInfo().operatingSystemVersion();
  call_capability(version.majorVersion as u64, version.minorVersion as u64)
}

#[cfg(not(target_os = "macos"))]
pub fn call() -> &'static str {
  "none"
}

/// The word `annoto --listen --mic-status` printed, as one the UI knows.
pub fn status_word(out: &str) -> Option<&'static str> {
  match out.trim() {
    "granted" => Some("granted"),
    "denied" => Some("denied"),
    "restricted" => Some("restricted"),
    "undetermined" => Some("undetermined"),
    "none" => Some("none"),
    _ => None,
  }
}

/// Forgets what macOS keeps about Annoto and the microphone, so the next use asks again. An
/// unsigned (ad-hoc) build is a new app to macOS after every rebuild: an Allow given to an older
/// build no longer counts, though System Settings still shows Annoto switched on.
#[cfg(target_os = "macos")]
pub fn reset_mic(bundle_id: &str) -> Result<(), String> {
  let out = std::process::Command::new("/usr/bin/tccutil")
    .args(["reset", "Microphone", bundle_id])
    .output()
    .map_err(|e| format!("tccutil: {e}"))?;
  if out.status.success() {
    Ok(())
  } else {
    Err(format!("tccutil: {}", String::from_utf8_lossy(&out.stderr).trim()))
  }
}

#[cfg(not(target_os = "macos"))]
pub fn reset_mic(_bundle_id: &str) -> Result<(), String> {
  Ok(())
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn status_word_reads_back_what_mic_status_prints() {
    for w in ["granted", "denied", "restricted", "undetermined", "none"] {
      assert_eq!(status_word(&format!("{w}\n")), Some(w));
    }
    assert_eq!(status_word("Usage: annoto --listen"), None);
  }

  #[test]
  fn the_microphone_status_reads_as_words() {
    assert_eq!(mic_status_name(0), "undetermined");
    assert_eq!(mic_status_name(1), "restricted");
    assert_eq!(mic_status_name(2), "denied");
    assert_eq!(mic_status_name(3), "granted");
  }

  #[test]
  fn call_audio_can_be_asked_from_macos_14_6() {
    assert_eq!(call_capability(14, 5), "unavailable");
    assert_eq!(call_capability(14, 6), "askable");
    assert_eq!(call_capability(26, 4), "askable");
  }
}
