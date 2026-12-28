//! An engine kept loaded between requests: starting one takes from half a second to several seconds, and it holds
//! memory. So it starts with the first request and stops after a while unused. Dictation, Rewrite and the week's
//! recap keep the writing model (tidy.rs); search by meaning keeps its own small one (meaning.rs).

use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};

use super::summary::{ready, start, Endpoint, Job, Server};

const IDLE: Duration = Duration::from_secs(120);

struct Warm {
  server: Server,
  dir: PathBuf,
  used: Instant,
}

pub(super) struct Kept {
  job: Job,
  slot: Mutex<Option<Warm>>,
}

impl Kept {
  pub(super) const fn new(job: Job) -> Kept {
    Kept { job, slot: Mutex::new(None) }
  }

  fn slot(&self) -> MutexGuard<'_, Option<Warm>> {
    self.slot.lock().unwrap_or_else(|e| e.into_inner())
  }

  /// The kept engine's address, starting it when none runs from `dir`.
  pub(super) fn endpoint(&'static self, dir: &Path) -> Result<Endpoint, String> {
    let mut slot = self.slot();
    if slot.as_ref().is_none_or(|w| w.server.exited().is_some() || w.dir != dir) {
      *slot = None;
      *slot = Some(Warm { server: start(dir, self.job)?, dir: dir.to_path_buf(), used: Instant::now() });
      std::thread::spawn(|| self.cool_when_idle());
    }
    let warm = slot.as_mut().expect("just set");
    warm.used = Instant::now();
    Ok((*warm.server).clone())
  }

  fn cool_when_idle(&self) {
    loop {
      std::thread::sleep(IDLE / 4);
      let mut slot = self.slot();
      match slot.as_ref() {
        Some(w) if w.used.elapsed() < IDLE => continue,
        Some(_) => *slot = None,
        None => {}
      }
      return;
    }
  }

  /// Stops the kept engine and gives its memory back.
  pub(super) fn cool(&self) {
    self.slot().take();
  }

  /// The kept engine, started if needed, once it answers.
  pub(super) async fn engine(&'static self, dir: &Path) -> Result<Endpoint, String> {
    let endpoint = self.endpoint(dir)?;
    ready(&endpoint).await?;
    Ok(endpoint)
  }
}
