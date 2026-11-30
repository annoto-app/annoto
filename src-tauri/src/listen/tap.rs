//! What the Mac plays, through a Core Audio process tap (macOS 14.2+; system audio permission): a
//! global tap of every process' output behind a private aggregate device, which cpal then opens
//! as an ordinary input. cpal's own loopback taps a single output device and, when that device has
//! a microphone too (AirPods, a USB headset), opens the microphone instead — the call would be lost.

use std::ptr::NonNull;

use objc2::rc::Retained;
use objc2::runtime::{AnyClass, AnyObject};
use objc2::AnyThread;
use objc2_core_audio::{
  kAudioAggregateDeviceIsPrivateKey, kAudioAggregateDeviceNameKey, kAudioAggregateDeviceTapAutoStartKey, kAudioAggregateDeviceTapListKey, kAudioAggregateDeviceUIDKey,
  kAudioSubTapDriftCompensationKey, kAudioSubTapUIDKey, AudioHardwareCreateAggregateDevice, AudioHardwareCreateProcessTap, AudioHardwareDestroyAggregateDevice,
  AudioHardwareDestroyProcessTap, AudioObjectID, CATapDescription, CATapMuteBehavior,
};
use objc2_core_foundation::CFDictionary;
use objc2_foundation::{NSArray, NSDictionary, NSNumber, NSString};

/// The tap and its device; both go when this is dropped.
pub struct SystemTap {
  tap: AudioObjectID,
  aggregate: AudioObjectID,
  /// The aggregate device's UID, which is cpal's device id for it.
  pub uid: String,
}

fn key(name: &std::ffi::CStr) -> Retained<NSString> {
  NSString::from_str(&name.to_string_lossy())
}

fn dictionary(entries: &[(Retained<NSString>, Retained<AnyObject>)]) -> Retained<NSDictionary<NSString, AnyObject>> {
  let keys: Vec<&NSString> = entries.iter().map(|(k, _)| &**k).collect();
  let values: Vec<&AnyObject> = entries.iter().map(|(_, v)| &**v).collect();
  NSDictionary::from_slices(&keys, &values)
}

/// Whether the system has the Objective-C class: the tap API arrived in macOS 14.2, and before it
/// objc2 would panic looking the class up — the recording must go on with the microphone instead.
fn require_class(name: &std::ffi::CStr) -> Result<(), String> {
  AnyClass::get(name).map(|_| ()).ok_or_else(|| "Recording the call needs macOS 14.2 or later".to_string())
}

impl SystemTap {
  pub fn create() -> Result<Self, String> {
    require_class(c"CATapDescription")?;
    // SAFETY: plain Objective-C object creation and setters on a description we own.
    let description = unsafe {
      let d = CATapDescription::initStereoGlobalTapButExcludeProcesses(CATapDescription::alloc(), &NSArray::new());
      d.setPrivate(true);
      d.setMuteBehavior(CATapMuteBehavior::Unmuted);
      d
    };
    let mut tap: AudioObjectID = 0;
    // SAFETY: a valid description and a place for the id.
    let status = unsafe { AudioHardwareCreateProcessTap(Some(&description), &mut tap) };
    if status != 0 {
      return Err(format!("Core Audio refused the tap ({status})"));
    }
    // SAFETY: reading the UUID the system assigned to our description.
    let tap_uid = unsafe { description.UUID().UUIDString() };
    let uid = format!("com.luigibarbato.annoto.call.{}", std::process::id());
    let yes = || -> Retained<AnyObject> { Retained::into_super(Retained::into_super(Retained::into_super(NSNumber::new_bool(true)))) };
    let sub_tap = dictionary(&[(key(kAudioSubTapUIDKey), Retained::into_super(Retained::into_super(tap_uid))), (key(kAudioSubTapDriftCompensationKey), yes())]);
    let taps = NSArray::from_retained_slice(&[sub_tap]);
    let properties = dictionary(&[
      (key(kAudioAggregateDeviceNameKey), Retained::into_super(Retained::into_super(NSString::from_str("Annoto call")))),
      (key(kAudioAggregateDeviceUIDKey), Retained::into_super(Retained::into_super(NSString::from_str(&uid)))),
      (key(kAudioAggregateDeviceTapListKey), Retained::into_super(Retained::into_super(taps))),
      (key(kAudioAggregateDeviceTapAutoStartKey), yes()),
      (key(kAudioAggregateDeviceIsPrivateKey), yes()),
    ]);
    let mut aggregate: AudioObjectID = 0;
    // SAFETY: NSDictionary is toll-free bridged to CFDictionary; the pointer lives for the call.
    let status = unsafe { AudioHardwareCreateAggregateDevice(&*(Retained::as_ptr(&properties) as *const CFDictionary), NonNull::from(&mut aggregate)) };
    if status != 0 {
      // SAFETY: the tap created above, destroyed once.
      unsafe { AudioHardwareDestroyProcessTap(tap) };
      return Err(format!("Core Audio refused the call device ({status})"));
    }
    Ok(Self { tap, aggregate, uid })
  }
}

impl Drop for SystemTap {
  fn drop(&mut self) {
    // SAFETY: both created in `create`, destroyed once, device before tap.
    unsafe {
      AudioHardwareDestroyAggregateDevice(self.aggregate);
      AudioHardwareDestroyProcessTap(self.tap);
    }
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn a_system_without_the_tap_is_told_not_crashed() {
    assert_eq!(require_class(c"AnnotoNoSuchClass").unwrap_err(), "Recording the call needs macOS 14.2 or later");
    assert!(require_class(c"NSObject").is_ok());
  }
}
