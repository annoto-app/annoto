//! Summary engines that outlive Annoto. `summary::stop_all` runs only on a clean quit: after a
//! crash, a kill or a restart of the dev build, an engine went on holding gigabytes until a reboot.
//! On Windows each engine joins a job object the system closes with Annoto, which ends the engine.
//! Elsewhere each engine leaves a note — its PID, holding Annoto's — and the next Annoto to start
//! ends those whose Annoto is gone.

use std::path::{Path, PathBuf};
use std::process::Child;
use std::sync::OnceLock;

/// The notes' folder, once `setup` ran (never in unit tests of other modules).
static NOTES: OnceLock<PathBuf> = OnceLock::new();

/// Remembers where the notes go (beside the summary engines, in `models`) and ends the engines an
/// earlier Annoto left behind.
pub fn setup(models: &Path) {
  let notes = models.join("engines");
  let _ = NOTES.set(notes.clone());
  let stopped = stop_leftovers(&notes);
  if stopped > 0 {
    log::info!("listen: stopped {stopped} summary engine(s) an earlier run left behind");
  }
}

/// A summary engine just started.
pub fn started(child: &Child) {
  #[cfg(windows)]
  bind(child);
  #[cfg(unix)]
  if let Some(notes) = NOTES.get() {
    let _ = std::fs::create_dir_all(notes);
    let _ = std::fs::write(notes.join(child.id().to_string()), std::process::id().to_string());
  }
}

/// A summary engine is being stopped by Annoto.
pub fn ended(pid: u32) {
  if let Some(notes) = NOTES.get() {
    let _ = std::fs::remove_file(notes.join(pid.to_string()));
  }
}

/// Ends the engines noted in `notes` whose Annoto is gone, and forgets every note but those of an
/// Annoto still running (the dev build and the app share the folder). How many it ended.
#[cfg(unix)]
pub fn stop_leftovers(notes: &Path) -> usize {
  let Ok(entries) = std::fs::read_dir(notes) else { return 0 };
  let mut stopped = 0;
  for path in entries.flatten().map(|e| e.path()) {
    let engine = path.file_name().and_then(|n| n.to_str()).and_then(|n| n.parse::<i32>().ok());
    let owner = std::fs::read_to_string(&path).ok().and_then(|o| o.trim().parse::<i32>().ok());
    if let (Some(_), Some(owner)) = (engine, owner) {
      if alive(owner) {
        continue;
      }
    }
    // The PID may be another program's by now: only a summary engine is ended.
    if let Some(engine) = engine.filter(|&pid| alive(pid) && is_engine(pid)) {
      // SAFETY: kill only sends a signal to the process `engine`, checked just above to be an engine.
      if unsafe { libc::kill(engine, libc::SIGTERM) } == 0 {
        stopped += 1;
      }
    }
    let _ = std::fs::remove_file(&path);
  }
  stopped
}

#[cfg(not(unix))]
pub fn stop_leftovers(_notes: &Path) -> usize {
  0
}

#[cfg(unix)]
fn alive(pid: i32) -> bool {
  // SAFETY: signal 0 only asks whether the process exists; EPERM means it does, as someone else's.
  pid > 0 && (unsafe { libc::kill(pid, 0) } == 0 || std::io::Error::last_os_error().raw_os_error() == Some(libc::EPERM))
}

/// Whether `pid` runs `llama-server`, as its command line says.
#[cfg(unix)]
fn is_engine(pid: i32) -> bool {
  std::process::Command::new("ps")
    .args(["-p", &pid.to_string(), "-o", "args="])
    .output()
    .is_ok_and(|out| String::from_utf8_lossy(&out.stdout).contains("llama-server"))
}

/// Puts the engine in a job object that ends it when Annoto's last handle to the job closes — when
/// Annoto exits, however it exits.
#[cfg(windows)]
fn bind(child: &Child) {
  use std::os::windows::io::AsRawHandle;
  use windows_sys::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation, SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
    JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
  };
  // The handle as a number: a raw pointer can't sit in a static. Never closed: the system closes it with Annoto.
  static JOB: OnceLock<usize> = OnceLock::new();
  let job = *JOB.get_or_init(|| {
    // SAFETY: a new unnamed job with default security; the limits struct is plain data, zeroed then set.
    unsafe {
      let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
      if job.is_null() {
        return 0;
      }
      let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
      limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
      let size = std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32;
      if SetInformationJobObject(job, JobObjectExtendedLimitInformation, (&raw const limits).cast(), size) == 0 {
        return 0;
      }
      job as usize
    }
  });
  if job == 0 {
    log::warn!("listen: no job object; a summary engine may outlive Annoto");
    return;
  }
  // SAFETY: both handles are live: the job for Annoto's lifetime, the child's while `child` is.
  if unsafe { AssignProcessToJobObject(job as _, child.as_raw_handle() as _) } == 0 {
    log::warn!("listen: a summary engine is not in the job; it may outlive Annoto");
  }
}

#[cfg(all(test, unix))]
mod tests {
  use super::*;
  use std::process::Command;
  use std::time::{Duration, Instant};

  fn tempdir(name: &str) -> PathBuf {
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
    let dir = std::env::temp_dir().join(format!("annoto-leftovers-{name}-{}-{stamp}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    dir
  }

  /// A process whose command line says `llama-server`, as a summary engine's does (no `exec`: the
  /// shell stays, under that name).
  fn fake_engine() -> Child {
    let bin = tempdir("bin").join("llama-server");
    std::fs::write(&bin, "#!/bin/sh\nsleep 30\nexit 0\n").unwrap();
    Command::new("/bin/sh").arg(&bin).spawn().unwrap()
  }

  /// The PID of a process that already ended.
  fn gone() -> u32 {
    let mut child = Command::new("true").spawn().unwrap();
    child.wait().unwrap();
    child.id()
  }

  fn ends_soon(child: &mut Child) -> bool {
    let until = Instant::now() + Duration::from_secs(5);
    while Instant::now() < until {
      if child.try_wait().unwrap().is_some() {
        return true;
      }
      std::thread::sleep(Duration::from_millis(20));
    }
    false
  }

  #[test]
  fn an_engine_whose_annoto_is_gone_is_ended_and_forgotten() {
    let notes = tempdir("gone");
    let mut engine = fake_engine();
    std::fs::write(notes.join(engine.id().to_string()), gone().to_string()).unwrap();
    assert_eq!(stop_leftovers(&notes), 1);
    assert!(ends_soon(&mut engine), "the engine is still running");
    assert!(!notes.join(engine.id().to_string()).exists());
  }

  #[test]
  fn an_engine_of_an_annoto_still_running_is_kept() {
    let notes = tempdir("running");
    let mut engine = fake_engine();
    std::fs::write(notes.join(engine.id().to_string()), std::process::id().to_string()).unwrap();
    assert_eq!(stop_leftovers(&notes), 0);
    assert!(engine.try_wait().unwrap().is_none());
    assert!(notes.join(engine.id().to_string()).exists());
    engine.kill().unwrap();
    engine.wait().unwrap();
  }

  #[test]
  fn a_pid_now_another_programs_is_left_alone() {
    let notes = tempdir("reused");
    let mut other = Command::new("sleep").arg("30").spawn().unwrap();
    std::fs::write(notes.join(other.id().to_string()), gone().to_string()).unwrap();
    std::fs::write(notes.join("not-a-pid"), "x").unwrap();
    assert_eq!(stop_leftovers(&notes), 0);
    assert!(other.try_wait().unwrap().is_none());
    assert_eq!(std::fs::read_dir(&notes).unwrap().count(), 0);
    other.kill().unwrap();
    other.wait().unwrap();
  }
}
