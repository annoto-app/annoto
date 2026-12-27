//! The speech model (meeting recording spec §3): Parakeet TDT 0.6B v3 and Silero VAD, downloaded
//! once at the app's first launch, in the background — never when a recording starts. Every file
//! has a fixed address, size and sha256; it is written beside its final name, resumed after an
//! interruption, and moved in only once it matches. The `ready` mark is written last.

use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, Manager};

pub const DIR_NAME: &str = "parakeet-tdt-0.6b-v3-int8";
const READY: &str = "ready";
/// The Parakeet files, pinned to one commit of the sherpa-onnx export.
const PARAKEET: &str = "https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/resolve/2bda32ec70b097a55adaa07d9a7173915b43cc78";

pub struct ModelFile {
  pub name: String,
  pub url: String,
  pub size: u64,
  pub sha256: String,
}

pub fn files() -> Vec<ModelFile> {
  let parakeet = |name: &str, size: u64, sha256: &str| ModelFile { name: name.into(), url: format!("{PARAKEET}/{name}"), size, sha256: sha256.into() };
  vec![
    parakeet("encoder.int8.onnx", 652_184_281, "acfc2b4456377e15d04f0243af540b7fe7c992f8d898d751cf134c3a55fd2247"),
    parakeet("decoder.int8.onnx", 11_845_275, "179e50c43d1a9de79c8a24149a2f9bac6eb5981823f2a2ed88d655b24248db4e"),
    parakeet("joiner.int8.onnx", 6_355_277, "3164c13fc2821009440d20fcb5fdc78bff28b4db2f8d0f0b329101719c0948b3"),
    parakeet("tokens.txt", 93_939, "d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d"),
    ModelFile {
      name: "silero_vad.onnx".into(),
      url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx".into(),
      size: 643_854,
      sha256: "9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6".into(),
    },
  ]
}

pub fn is_ready(dir: &Path) -> bool {
  dir.join(READY).exists()
}

fn size_of(path: &Path) -> Option<u64> {
  std::fs::metadata(path).ok().map(|m| m.len())
}

fn sha256_of(path: &Path) -> Result<String, String> {
  let mut file = std::fs::File::open(path).map_err(|e| e.to_string())?;
  let mut hash = Sha256::new();
  let mut buf = vec![0u8; 1 << 20];
  loop {
    let n = file.read(&mut buf).map_err(|e| e.to_string())?;
    if n == 0 {
      break;
    }
    hash.update(&buf[..n]);
  }
  Ok(hash.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

/// Downloads what is missing of `files` into `dir`, unpacks an archive among them, then marks it
/// ready — only then, so a quit while unpacking starts over instead of leaving half an engine. `progress` gets the share
/// of all bytes present, from 0 to 1.
pub async fn download(dir: &Path, files: &[ModelFile], progress: impl Fn(f64) + Send) -> Result<(), String> {
  std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
  let client = reqwest::Client::builder()
    .connect_timeout(Duration::from_secs(30))
    .read_timeout(Duration::from_secs(60))
    .build()
    .map_err(|e| e.to_string())?;
  let total = files.iter().map(|f| f.size).sum::<u64>().max(1) as f64;
  let mut done = 0;
  for file in files {
    if size_of(&dir.join(&file.name)) != Some(file.size) {
      fetch(&client, dir, file, |got| progress((done + got) as f64 / total)).await?;
    }
    done += file.size;
    progress(done as f64 / total);
  }
  unpack(dir, files)?;
  std::fs::write(dir.join(READY), b"").map_err(|e| e.to_string())?;
  progress(1.0);
  Ok(())
}

/// One file into `<name>.part`, from where an earlier attempt stopped; checked, then moved in.
async fn fetch(client: &reqwest::Client, dir: &Path, file: &ModelFile, progress: impl Fn(u64)) -> Result<(), String> {
  let part = dir.join(format!("{}.part", file.name));
  let mut have = size_of(&part).unwrap_or(0);
  if have > file.size {
    let _ = std::fs::remove_file(&part);
    have = 0;
  }
  // Whole already (the app quit while checking it): a range past the end would only get a 416.
  if have == file.size {
    return settle(dir, file, part).await;
  }
  let mut request = client.get(&file.url);
  if have > 0 {
    request = request.header(reqwest::header::RANGE, format!("bytes={have}-"));
  }
  let mut response = request.send().await.map_err(|e| format!("Could not download {}: {e}", file.name))?;
  // A server that ignores the range sends the whole file: start over rather than append it.
  let resume = match response.status().as_u16() {
    206 => true,
    200 => false,
    code => return Err(format!("HTTP {code} for {}", file.name)),
  };
  if !resume {
    have = 0;
  }
  let mut options = std::fs::OpenOptions::new();
  if resume { options.append(true) } else { options.write(true).create(true).truncate(true) };
  let mut out = options.open(&part).map_err(|e| e.to_string())?;
  while let Some(chunk) = response.chunk().await.map_err(|e| format!("Could not download {}: {e}", file.name))? {
    out.write_all(&chunk).map_err(|e| e.to_string())?;
    have += chunk.len() as u64;
    progress(have);
  }
  out.flush().map_err(|e| e.to_string())?;
  drop(out);
  if have < file.size {
    return Err(format!("{} stopped at {have} of {} bytes", file.name, file.size));
  }
  settle(dir, file, part).await
}

/// Moves a downloaded file into place once its size and sha256 match; else removes it.
async fn settle(dir: &Path, file: &ModelFile, part: PathBuf) -> Result<(), String> {
  let check = part.clone();
  let sha = tauri::async_runtime::spawn_blocking(move || sha256_of(&check)).await.map_err(|e| e.to_string())??;
  if size_of(&part) != Some(file.size) || sha != file.sha256 {
    let _ = std::fs::remove_file(&part);
    return Err(format!("{} did not match its checksum", file.name));
  }
  std::fs::rename(&part, dir.join(&file.name)).map_err(|e| e.to_string())
}

#[derive(Clone, Debug, Default, PartialEq)]
pub enum ModelStatus {
  #[default]
  Missing,
  Downloading(f64),
  Ready,
  Failed(String),
  /// No build for this platform: nothing to download, nothing to retry.
  Unavailable,
}

impl ModelStatus {
  pub fn to_json(&self) -> Value {
    match self {
      ModelStatus::Missing => json!({ "state": "missing" }),
      ModelStatus::Downloading(progress) => json!({ "state": "downloading", "progress": progress }),
      ModelStatus::Ready => json!({ "state": "ready" }),
      ModelStatus::Failed(message) => json!({ "state": "failed", "message": message }),
      ModelStatus::Unavailable => json!({ "state": "unavailable" }),
    }
  }
}

/// What Annoto downloads. The first two come at the first launch, one after the other (spec §3): the speech model,
/// then the summary engine (llama.cpp for this platform and the summary model for this computer). The third only when
/// the person turns on search by meaning (docs/search-by-meaning.md).
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Pack {
  Speech,
  /// llama.cpp and one summary model, in that model's folder.
  Summary(SummaryModel),
  /// llama.cpp and the model that turns text into vectors.
  Meaning,
}

impl Pack {
  fn files(self) -> Vec<ModelFile> {
    match self {
      Pack::Speech => files(),
      Pack::Summary(model) => with_llama(model.file()),
      Pack::Meaning => with_llama(meaning_file()),
    }
  }

  /// The window's event for this pack's status.
  fn event(self) -> &'static str {
    match self {
      Pack::Speech => "model",
      Pack::Summary(_) => "summaryModel",
      Pack::Meaning => "meaningModel",
    }
  }

  pub fn dir(self, app: &AppHandle) -> Result<PathBuf, String> {
    match self {
      Pack::Speech => models_dir(app, DIR_NAME),
      Pack::Summary(model) => models_dir(app, model.dir_name()),
      Pack::Meaning => models_dir(app, "embeddinggemma-300m"),
    }
  }

  /// Downloaded, checked and, where llama.cpp comes with it, unpacked.
  pub fn is_ready(self, dir: &Path) -> bool {
    is_ready(dir) && (self == Pack::Speech || crate::listen::summary::find_server(&dir.join("llama")).is_some())
  }
}

fn models_dir(app: &AppHandle, name: &str) -> Result<PathBuf, String> {
  Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("models").join(name))
}

/// Whether the llama.cpp build for this computer runs on its graphics chip: only the Apple silicon
/// build does (Metal); the others Annoto ships use the processor alone.
pub const HAS_GPU: bool = cfg!(all(target_os = "macos", target_arch = "aarch64"));

/// The memory the larger model needs on the computer: it holds 3.4 GB while it writes, beside the
/// speech model, the call and the browser; with less, the computer starts swapping.
const LARGE_MIN_MEMORY: u64 = 16 * 1024 * 1024 * 1024;

/// This computer's memory in bytes; 0 where it is not read (only a graphics chip makes it matter).
#[cfg(target_os = "macos")]
fn total_memory() -> u64 {
  let mut bytes: u64 = 0;
  let mut size = std::mem::size_of::<u64>();
  // SAFETY: hw.memsize is a u64; the name is NUL-terminated, and the out pointer and size match it.
  let read = unsafe { libc::sysctlbyname(c"hw.memsize".as_ptr(), (&raw mut bytes).cast(), &mut size, std::ptr::null_mut(), 0) };
  if read == 0 { bytes } else { 0 }
}

#[cfg(not(target_os = "macos"))]
fn total_memory() -> u64 {
  0
}

/// Why this computer runs the model it does, for the window.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Reason {
  /// A graphics chip and the memory for the larger model.
  Gpu,
  /// The processor alone: the larger model would fall behind a meeting.
  NoGpu,
  /// A graphics chip, but less memory than the larger model needs.
  LowMemory,
}

impl Reason {
  fn of(gpu: bool, memory: u64) -> Self {
    match (gpu, memory >= LARGE_MIN_MEMORY) {
      (false, _) => Reason::NoGpu,
      (true, false) => Reason::LowMemory,
      (true, true) => Reason::Gpu,
    }
  }

  fn as_str(self) -> &'static str {
    match self {
      Reason::Gpu => "gpu",
      Reason::NoGpu => "no-gpu",
      Reason::LowMemory => "low-memory",
    }
  }
}

/// The summary model. On a graphics chip the larger one writes a meeting's part in well under a
/// minute and keeps more of what was decided; on the processor alone even the smaller one takes
/// minutes, and the larger would fall behind a meeting (spec §3).
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum SummaryModel {
  /// Qwen3.5-2B.
  Small,
  /// Qwen3.5-4B.
  Large,
}

impl SummaryModel {
  pub fn chosen() -> Self {
    SummaryModel::for_reason(Reason::of(HAS_GPU, total_memory()))
  }

  fn for_reason(reason: Reason) -> Self {
    if reason == Reason::Gpu { SummaryModel::Large } else { SummaryModel::Small }
  }

  fn dir_name(self) -> &'static str {
    match self {
      SummaryModel::Small => "summary-qwen3.5-2b",
      SummaryModel::Large => "summary-qwen3.5-4b",
    }
  }

  pub fn name(self) -> &'static str {
    match self {
      SummaryModel::Small => "Qwen3.5-2B",
      SummaryModel::Large => "Qwen3.5-4B",
    }
  }

  fn file(self) -> ModelFile {
    let (repo, commit, size, sha256) = match self {
      SummaryModel::Small => ("Qwen3.5-2B-GGUF", "f6d5376be1edb4d416d56da11e5397a961aca8ae", 1_280_835_840, "aaf42c8b7c3cab2bf3d69c355048d4a0ee9973d48f16c731c0520ee914699223"),
      SummaryModel::Large => ("Qwen3.5-4B-GGUF", "e87f176479d0855a907a41277aca2f8ee7a09523", 2_740_937_888, "00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4"),
    };
    let name = format!("{}-Q4_K_M.gguf", self.name());
    ModelFile { url: format!("https://huggingface.co/unsloth/{repo}/resolve/{commit}/{name}"), name, size, sha256: sha256.into() }
  }

  /// About the most memory the engine holds while it writes a meeting's part, as measured with
  /// `llama-server` and Annoto's settings (on the graphics chip, or the processor alone).
  fn memory(self) -> u64 {
    match (self, HAS_GPU) {
      (SummaryModel::Large, _) => 3_400_000_000,
      (SummaryModel::Small, true) => 1_800_000_000,
      (SummaryModel::Small, false) => 2_800_000_000,
    }
  }

  fn to_json(self) -> Value {
    let ram = total_memory();
    json!({ "name": self.name(), "bytes": self.file().size, "memory": self.memory(), "gpu": HAS_GPU, "ram": ram, "reason": Reason::of(HAS_GPU, ram).as_str() })
  }
}

/// The engine for meeting summaries: the chosen model once it is there, the smaller one until then.
pub fn summary_engine_dir(app: &AppHandle) -> Result<PathBuf, String> {
  let chosen = Pack::Summary(SummaryModel::chosen());
  let dir = chosen.dir(app)?;
  if chosen.is_ready(&dir) {
    return Ok(dir);
  }
  Pack::Summary(SummaryModel::Small).dir(app)
}

/// The engine for dictation's writing pass: always the smaller model. The larger one takes several
/// seconds a sentence even on a graphics chip, and dictation waits on it.
pub fn dictation_engine_dir(app: &AppHandle) -> Result<PathBuf, String> {
  Pack::Summary(SummaryModel::Small).dir(app)
}

/// The summary engine's status for the window: the smaller model's download (dictation and the
/// first summaries need it), the model writing summaries now, and — where the larger one is chosen
/// and not there yet — how its download goes as `upgrade`.
pub fn summary_json(app: &AppHandle) -> Value {
  let small = status(app, Pack::Summary(SummaryModel::Small));
  let chosen = SummaryModel::chosen();
  if chosen == SummaryModel::Small {
    return with_engine(small, SummaryModel::Small);
  }
  let large = status(app, Pack::Summary(chosen));
  if large == ModelStatus::Ready {
    return with_engine(large, chosen);
  }
  let mut line = with_engine(small, SummaryModel::Small);
  let mut upgrade = large.to_json();
  upgrade["name"] = json!(chosen.name());
  upgrade["bytes"] = json!(chosen.file().size);
  line["upgrade"] = upgrade;
  line
}

fn with_engine(status: ModelStatus, model: SummaryModel) -> Value {
  let mut line = status.to_json();
  if status != ModelStatus::Unavailable {
    line["engine"] = model.to_json();
  }
  line
}

const LLAMA: &str = "https://github.com/ggml-org/llama.cpp/releases/download/b11757";

/// EmbeddingGemma 300M (Google, Gemma Terms of Use), the 8-bit build llama.cpp's authors publish.
fn meaning_file() -> ModelFile {
  let name = "embeddinggemma-300M-Q8_0.gguf";
  ModelFile {
    name: name.into(),
    url: format!("https://huggingface.co/ggml-org/embeddinggemma-300M-GGUF/resolve/0f741b5a6585bd53aeb15cd1372c56f2a0f65e12/{name}"),
    size: 333_590_944,
    sha256: "b5ce9d77a3fc4b3b39ccb5643c36777911cc4eb46a66962eadfa3f5f60490d63".into(),
  }
}

/// This platform's llama.cpp build and `model`; nothing where there is no build.
fn with_llama(model: ModelFile) -> Vec<ModelFile> {
  let llama = match (std::env::consts::OS, std::env::consts::ARCH) {
    ("macos", "aarch64") => Some(("llama-b11757-bin-macos-arm64.tar.gz", 16_103_460, "7213e3ad873881455e4535d8167ad5aa49262c9c6d3acd2e262974785e94156f")),
    ("macos", "x86_64") => Some(("llama-b11757-bin-macos-x64.tar.gz", 11_809_345, "e14f1f76373cc064706fb509c83795ed2b2c0792e93cc64a204da4aa3bc75d0c")),
    ("linux", "x86_64") => Some(("llama-b11757-bin-ubuntu-x64.tar.gz", 22_240_656, "87aae0ada6ace2aa82e098994ef92ed76677b221941ce940c83757a89f2b1a6e")),
    ("windows", "x86_64") => Some(("llama-b11757-bin-win-cpu-x64.zip", 23_959_344, "d4e4b86bf125716e26514ffb20605aff2e7628f5dc063211fdf57ac7c150f797")),
    _ => None,
  };
  let Some((name, size, sha256)) = llama else { return Vec::new() };
  vec![ModelFile { name: name.into(), url: format!("{LLAMA}/{name}"), size, sha256: sha256.into() }, model]
}

/// Unpacks the llama.cpp archive into `llama/` with the system's `tar` (bsdtar on Windows reads
/// the zip too).
fn unpack(dir: &Path, files: &[ModelFile]) -> Result<(), String> {
  let Some(archive) = files.iter().find(|f| f.name.ends_with(".tar.gz") || f.name.ends_with(".zip")) else { return Ok(()) };
  let into = dir.join("llama");
  let _ = std::fs::remove_dir_all(&into);
  std::fs::create_dir_all(&into).map_err(|e| e.to_string())?;
  let mut tar = std::process::Command::new("tar");
  tar.arg("-xf").arg(dir.join(&archive.name)).arg("-C").arg(&into).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
  #[cfg(windows)]
  {
    use std::os::windows::process::CommandExt;
    tar.creation_flags(crate::listen::summary::CREATE_NO_WINDOW);
  }
  let status = tar.status().map_err(|e| format!("Could not unpack the summary engine: {e}"))?;
  if !status.success() {
    return Err("Could not unpack the summary engine".into());
  }
  Ok(())
}

/// Where each download stands, for `listen_check` and the window.
#[derive(Default)]
pub struct ModelState {
  speech: Mutex<ModelStatus>,
  small: Mutex<ModelStatus>,
  large: Mutex<ModelStatus>,
  meaning: Mutex<ModelStatus>,
  running: std::sync::atomic::AtomicBool,
  /// The download of the model for search by meaning, while it runs: the person can stop it.
  meaning_task: Mutex<Option<tauri::async_runtime::JoinHandle<()>>>,
}

impl ModelState {
  fn slot(&self, pack: Pack) -> &Mutex<ModelStatus> {
    match pack {
      Pack::Speech => &self.speech,
      Pack::Summary(SummaryModel::Small) => &self.small,
      Pack::Summary(SummaryModel::Large) => &self.large,
      Pack::Meaning => &self.meaning,
    }
  }
}

pub fn model_dir(app: &AppHandle) -> Result<PathBuf, String> {
  Pack::Speech.dir(app)
}

pub fn status(app: &AppHandle, pack: Pack) -> ModelStatus {
  if pack.dir(app).is_ok_and(|dir| pack.is_ready(&dir)) {
    return ModelStatus::Ready;
  }
  app.state::<ModelState>().slot(pack).lock().map(|s| s.clone()).unwrap_or_default()
}

/// Keeps the status and tells the window, as a `listen` line `{"type":"model"|"summaryModel"|"meaningModel",…}`.
fn set(app: &AppHandle, pack: Pack, status: ModelStatus) {
  if let Ok(mut current) = app.state::<ModelState>().slot(pack).lock() {
    *current = status.clone();
  }
  let mut line = match pack {
    Pack::Speech => status.to_json(),
    Pack::Summary(_) => summary_json(app),
    Pack::Meaning => meaning_json(app),
  };
  line["type"] = json!(pack.event());
  let _ = app.emit("listen", line);
}

/// One pack: already there, or downloaded (and unpacked) now.
async fn fetch_pack(app: &AppHandle, pack: Pack) {
  let Ok(dir) = pack.dir(app) else { return };
  if pack.is_ready(&dir) {
    set(app, pack, ModelStatus::Ready);
    return;
  }
  let files = pack.files();
  if files.is_empty() {
    set(app, pack, ModelStatus::Unavailable);
    return;
  }
  set(app, pack, ModelStatus::Downloading(0.0));
  log::info!("listen: downloading {pack:?}");
  let shown = AtomicU32::new(u32::MAX);
  let result = download(&dir, &files, |p| {
    let percent = (p * 100.0).floor() as u32;
    if shown.swap(percent, Ordering::Relaxed) != percent {
      set(app, pack, ModelStatus::Downloading(p));
    }
  })
  .await;
  match result {
    Ok(()) => {
      log::info!("listen: {pack:?} is ready");
      set(app, pack, ModelStatus::Ready);
    }
    Err(message) => {
      log::warn!("listen: {pack:?} download failed: {message}");
      set(app, pack, ModelStatus::Failed(message));
    }
  }
}

/// Fetches what is missing — the speech model first, then the summary engine — unless a download is
/// already running.
pub fn start_download(app: &AppHandle) {
  if app.state::<ModelState>().running.swap(true, Ordering::SeqCst) {
    return;
  }
  let app = app.clone();
  tauri::async_runtime::spawn(async move {
    fetch_pack(&app, Pack::Speech).await;
    // The smaller model first: dictation needs it, and it writes the summaries until the larger one comes.
    fetch_pack(&app, Pack::Summary(SummaryModel::Small)).await;
    if SummaryModel::chosen() == SummaryModel::Large {
      fetch_pack(&app, Pack::Summary(SummaryModel::Large)).await;
    }
    app.state::<ModelState>().running.store(false, Ordering::SeqCst);
  });
}

/// In the folder of the model for search by meaning from the moment the person asks for it until they stop it: a
/// download cut short by a quit goes on at the next start, a stopped one waits.
const WANTED: &str = "wanted";

/// The bytes of `files` that are in `dir`, whole or in part.
fn bytes_there(dir: &Path, files: &[ModelFile]) -> u64 {
  files.iter().map(|f| size_of(&dir.join(&f.name)).or_else(|| size_of(&dir.join(format!("{}.part", f.name)))).unwrap_or(0)).sum()
}

/// The model for search by meaning, for the window: its status, its size and how much of it is there.
pub fn meaning_json(app: &AppHandle) -> Value {
  let files = Pack::Meaning.files();
  let status = if files.is_empty() { ModelStatus::Unavailable } else { status(app, Pack::Meaning) };
  let mut line = status.to_json();
  line["bytes"] = json!(files.iter().map(|f| f.size).sum::<u64>());
  line["have"] = json!(Pack::Meaning.dir(app).map(|dir| bytes_there(&dir, &files)).unwrap_or(0));
  line
}

/// Downloads the model for search by meaning, from where an earlier download stopped.
pub fn start_meaning(app: &AppHandle) -> Result<(), String> {
  let state = app.state::<ModelState>();
  let mut task = state.meaning_task.lock().map_err(|_| "The download is busy")?;
  if task.as_ref().is_some_and(|t| !t.inner().is_finished()) {
    return Ok(());
  }
  let dir = Pack::Meaning.dir(app)?;
  std::fs::create_dir_all(&dir).and_then(|()| std::fs::write(dir.join(WANTED), b"")).map_err(|e| e.to_string())?;
  let app = app.clone();
  *task = Some(tauri::async_runtime::spawn(async move { fetch_pack(&app, Pack::Meaning).await }));
  Ok(())
}

/// Goes on with a download of it that a quit cut short.
pub fn resume_meaning(app: &AppHandle) {
  let cut_short = Pack::Meaning.dir(app).is_ok_and(|dir| dir.join(WANTED).exists() && !Pack::Meaning.is_ready(&dir));
  if cut_short {
    if let Err(e) = start_meaning(app) {
      log::warn!("listen: could not go on with the download for search by meaning: {e}");
    }
  }
}

/// Stops the download; what came stays, for the next one to go on from.
pub async fn stop_meaning(app: &AppHandle) -> Result<(), String> {
  let task = app.state::<ModelState>().meaning_task.lock().map_err(|_| "The download is busy")?.take();
  if let Some(task) = task {
    task.abort();
    // It ends at its next pause: the unpacking has none, and must not write into a folder being deleted.
    let _ = task.await;
  }
  let _ = std::fs::remove_file(Pack::Meaning.dir(app)?.join(WANTED));
  set(app, Pack::Meaning, ModelStatus::Missing);
  Ok(())
}

/// Deletes the model, or the part of it that came. Its engine must be stopped first.
pub async fn remove_meaning(app: &AppHandle) -> Result<(), String> {
  stop_meaning(app).await?;
  let dir = Pack::Meaning.dir(app)?;
  if dir.exists() {
    std::fs::remove_dir_all(&dir).map_err(|e| format!("Could not delete the model: {e}"))?;
  }
  set(app, Pack::Meaning, ModelStatus::Missing);
  Ok(())
}

#[cfg(test)]
mod tests {
  use super::*;
  use sha2::{Digest, Sha256};
  use std::collections::HashMap;
  use std::sync::{Arc, Mutex};

  fn tempdir(name: &str) -> PathBuf {
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
    let dir = std::env::temp_dir().join(format!("annoto-model-{name}-{}-{stamp}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    dir
  }

  fn sha(bytes: &[u8]) -> String {
    Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect()
  }

  /// What the test server saw: the `Range` header of every request, by path.
  type Seen = Arc<Mutex<HashMap<String, Vec<Option<String>>>>>;

  /// Serves `bodies` on 127.0.0.1, honouring `Range: bytes=N-` with 206 unless `ignore_range`.
  fn serve(bodies: HashMap<String, Vec<u8>>, ignore_range: bool) -> (String, Seen) {
    let server = tiny_http::Server::http("127.0.0.1:0").unwrap();
    let port = server.server_addr().to_ip().unwrap().port();
    let seen: Seen = Arc::default();
    let log = seen.clone();
    std::thread::spawn(move || {
      for req in server.incoming_requests() {
        let path = req.url().to_string();
        let range = req.headers().iter().find(|h| h.field.equiv("Range")).map(|h| h.value.to_string());
        log.lock().unwrap().entry(path.clone()).or_default().push(range.clone());
        let Some(body) = bodies.get(&path) else {
          let _ = req.respond(tiny_http::Response::from_string("").with_status_code(404));
          continue;
        };
        let from = range.as_deref().and_then(|r| r.strip_prefix("bytes=")).and_then(|r| r.trim_end_matches('-').parse::<usize>().ok());
        let _ = match from {
          Some(n) if !ignore_range && n >= body.len() => req.respond(tiny_http::Response::from_string("").with_status_code(416)),
          Some(n) if !ignore_range => req.respond(tiny_http::Response::from_data(body[n..].to_vec()).with_status_code(206)),
          _ => req.respond(tiny_http::Response::from_data(body.clone())),
        };
      }
    });
    (format!("http://127.0.0.1:{port}"), seen)
  }

  fn file(base: &str, name: &str, body: &[u8]) -> ModelFile {
    ModelFile { name: name.into(), url: format!("{base}/{name}"), size: body.len() as u64, sha256: sha(body) }
  }

  fn run(dir: &Path, files: &[ModelFile]) -> (Result<(), String>, Vec<f64>) {
    let seen = Mutex::new(Vec::new());
    let result = tauri::async_runtime::block_on(download(dir, files, |p| seen.lock().unwrap().push(p)));
    (result, seen.into_inner().unwrap())
  }

  #[test]
  fn downloads_checks_and_marks_ready() {
    let (a, b) = (b"first model file".to_vec(), vec![7u8; 5000]);
    let (base, _) = serve(HashMap::from([("/a.onnx".into(), a.clone()), ("/b.txt".into(), b.clone())]), false);
    let dir = tempdir("ok");
    let (result, progress) = run(&dir, &[file(&base, "a.onnx", &a), file(&base, "b.txt", &b)]);
    result.unwrap();
    assert_eq!(std::fs::read(dir.join("a.onnx")).unwrap(), a);
    assert_eq!(std::fs::read(dir.join("b.txt")).unwrap(), b);
    assert!(!std::fs::read_dir(&dir).unwrap().flatten().any(|e| e.file_name().to_string_lossy().ends_with(".part")));
    assert!(is_ready(&dir));
    assert_eq!(progress.last().copied(), Some(1.0));
  }

  #[test]
  fn no_summary_build_is_unavailable_not_failed() {
    assert_eq!(ModelStatus::Unavailable.to_json(), json!({ "state": "unavailable" }));
  }

  #[test]
  fn an_archive_that_does_not_unpack_is_not_marked_ready() {
    let junk = b"not an archive".to_vec();
    let (base, _) = serve(HashMap::from([("/engine.tar.gz".into(), junk.clone())]), false);
    let dir = tempdir("unpack");
    let (result, _) = run(&dir, &[file(&base, "engine.tar.gz", &junk)]);
    assert!(result.is_err());
    assert!(!is_ready(&dir));
  }

  #[test]
  fn resumes_a_partial_file() {
    let body: Vec<u8> = (0..100u8).collect();
    let (base, seen) = serve(HashMap::from([("/m.onnx".into(), body.clone())]), false);
    let dir = tempdir("resume");
    std::fs::write(dir.join("m.onnx.part"), &body[..10]).unwrap();
    run(&dir, &[file(&base, "m.onnx", &body)]).0.unwrap();
    assert_eq!(seen.lock().unwrap()["/m.onnx"], vec![Some("bytes=10-".to_string())]);
    assert_eq!(std::fs::read(dir.join("m.onnx")).unwrap(), body);
  }

  #[test]
  fn a_server_ignoring_range_restarts_the_file() {
    let body: Vec<u8> = (0..100u8).collect();
    let (base, _) = serve(HashMap::from([("/m.onnx".into(), body.clone())]), true);
    let dir = tempdir("norange");
    std::fs::write(dir.join("m.onnx.part"), &body[..10]).unwrap();
    run(&dir, &[file(&base, "m.onnx", &body)]).0.unwrap();
    assert_eq!(std::fs::read(dir.join("m.onnx")).unwrap(), body);
  }

  #[test]
  fn a_file_that_does_not_match_is_refused_and_removed() {
    let body = b"tampered".to_vec();
    let (base, _) = serve(HashMap::from([("/m.onnx".into(), body.clone())]), false);
    let dir = tempdir("bad");
    let mut wrong = file(&base, "m.onnx", &body);
    wrong.sha256 = sha(b"something else");
    let err = run(&dir, &[wrong]).0.unwrap_err();
    assert!(err.contains("did not match"), "{err}");
    assert!(!dir.join("m.onnx").exists());
    assert!(!dir.join("m.onnx.part").exists());
    assert!(!is_ready(&dir));
  }

  #[test]
  fn a_part_that_is_already_whole_is_checked_not_fetched() {
    // The app quit during the checksum or before the rename: the range would start past the end.
    let body: Vec<u8> = (0..100u8).collect();
    let (base, seen) = serve(HashMap::from([("/m.onnx".into(), body.clone())]), false);
    let dir = tempdir("whole");
    std::fs::write(dir.join("m.onnx.part"), &body).unwrap();
    run(&dir, &[file(&base, "m.onnx", &body)]).0.unwrap();
    assert_eq!(std::fs::read(dir.join("m.onnx")).unwrap(), body);
    assert!(!seen.lock().unwrap().contains_key("/m.onnx"));
  }

  #[test]
  fn a_complete_file_is_not_downloaded_again() {
    let (a, b) = (b"already here".to_vec(), b"still missing".to_vec());
    let (base, seen) = serve(HashMap::from([("/a.onnx".into(), a.clone()), ("/b.txt".into(), b.clone())]), false);
    let dir = tempdir("skip");
    std::fs::write(dir.join("a.onnx"), &a).unwrap();
    run(&dir, &[file(&base, "a.onnx", &a), file(&base, "b.txt", &b)]).0.unwrap();
    let seen = seen.lock().unwrap();
    assert!(!seen.contains_key("/a.onnx"), "{seen:?}");
    assert_eq!(seen["/b.txt"].len(), 1);
  }

  #[cfg(all(target_os = "macos", target_arch = "aarch64"))]
  #[test]
  fn the_summary_files_are_pinned() {
    let files = with_llama(SummaryModel::Large.file());
    assert_eq!(files[0].name, "llama-b11757-bin-macos-arm64.tar.gz");
    assert_eq!(files[0].size, 16_103_460);
    assert_eq!(files[0].sha256, "7213e3ad873881455e4535d8167ad5aa49262c9c6d3acd2e262974785e94156f");
    assert_eq!(files[1].name, "Qwen3.5-4B-Q4_K_M.gguf");
    let large = SummaryModel::Large.file();
    assert_eq!((large.name.as_str(), large.size), ("Qwen3.5-4B-Q4_K_M.gguf", 2_740_937_888));
    assert_eq!(large.sha256, "00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4");
    assert!(large.url.ends_with("/unsloth/Qwen3.5-4B-GGUF/resolve/e87f176479d0855a907a41277aca2f8ee7a09523/Qwen3.5-4B-Q4_K_M.gguf"), "{}", large.url);
  }

  #[test]
  fn the_model_for_search_by_meaning_is_pinned_and_comes_with_llama_cpp() {
    let model = meaning_file();
    assert_eq!((model.name.as_str(), model.size), ("embeddinggemma-300M-Q8_0.gguf", 333_590_944));
    assert_eq!(model.sha256, "b5ce9d77a3fc4b3b39ccb5643c36777911cc4eb46a66962eadfa3f5f60490d63");
    assert!(model.url.contains("/ggml-org/embeddinggemma-300M-GGUF/resolve/0f741b5a6585bd53aeb15cd1372c56f2a0f65e12/"), "{}", model.url);
    let files = Pack::Meaning.files();
    assert!(files.is_empty() || files[0].name.starts_with("llama-") && files[1].name == model.name);
  }

  #[test]
  fn what_is_there_counts_whole_files_and_parts() {
    let dir = tempdir("have");
    std::fs::write(dir.join("a.bin"), [0u8; 30]).unwrap();
    std::fs::write(dir.join("b.bin.part"), [0u8; 12]).unwrap();
    let named = |name: &str| ModelFile { name: name.into(), url: String::new(), size: 40, sha256: String::new() };
    assert_eq!(bytes_there(&dir, &[named("a.bin"), named("b.bin"), named("c.bin")]), 42);
  }

  #[test]
  fn a_stopped_download_goes_on_from_where_it_was() {
    let body: Vec<u8> = (0..200_000u32).map(|i| i as u8).collect();
    let (base, seen) = serve(HashMap::from([("/m.gguf".into(), body.clone())]), false);
    let dir = tempdir("stop");
    let files = || vec![file(&base, "m.gguf", &body)];
    let (into, wanted) = (dir.clone(), files());
    let (tx, rx) = std::sync::mpsc::channel();
    let task = tauri::async_runtime::spawn(async move {
      let _ = download(&into, &wanted, |_| { let _ = tx.send(()); std::thread::sleep(Duration::from_millis(20)); }).await;
    });
    rx.recv_timeout(Duration::from_secs(10)).unwrap();
    task.abort();
    let _ = tauri::async_runtime::block_on(task);
    let have = bytes_there(&dir, &files());
    assert!(have > 0, "nothing was kept");
    run(&dir, &files()).0.unwrap();
    assert_eq!(std::fs::read(dir.join("m.gguf")).unwrap(), body);
    let asked = seen.lock().unwrap()["/m.gguf"].clone();
    assert!(asked.len() == 1 || asked[1].is_some(), "started over: {asked:?}");
  }

  #[test]
  fn the_larger_model_only_with_a_graphics_chip_and_16_gb() {
    const GB: u64 = 1024 * 1024 * 1024;
    assert_eq!(Reason::of(true, 16 * GB), Reason::Gpu);
    assert_eq!(Reason::of(true, 8 * GB), Reason::LowMemory);
    assert_eq!(Reason::of(false, 64 * GB), Reason::NoGpu);
    assert_eq!(SummaryModel::for_reason(Reason::Gpu), SummaryModel::Large);
    assert_eq!(SummaryModel::for_reason(Reason::LowMemory), SummaryModel::Small);
    assert_eq!(SummaryModel::for_reason(Reason::NoGpu), SummaryModel::Small);
    if cfg!(target_os = "macos") {
      assert!(total_memory() >= 4 * GB, "{}", total_memory());
    }
    let small = SummaryModel::Small.file();
    assert_eq!((small.name.as_str(), small.size), ("Qwen3.5-2B-Q4_K_M.gguf", 1_280_835_840));
    assert!(small.url.ends_with("/unsloth/Qwen3.5-2B-GGUF/resolve/f6d5376be1edb4d416d56da11e5397a961aca8ae/Qwen3.5-2B-Q4_K_M.gguf"), "{}", small.url);
    // Each model downloads into its own folder: the smaller one stays for dictation beside the larger.
    assert_ne!(SummaryModel::Small.dir_name(), SummaryModel::Large.dir_name());
  }

  #[test]
  fn the_files_are_the_pinned_five() {
    let files = files();
    let names: Vec<&str> = files.iter().map(|f| f.name.as_str()).collect();
    assert_eq!(names, ["encoder.int8.onnx", "decoder.int8.onnx", "joiner.int8.onnx", "tokens.txt", "silero_vad.onnx"]);
    assert_eq!(files.iter().map(|f| f.size).sum::<u64>(), 652_184_281 + 11_845_275 + 6_355_277 + 93_939 + 643_854);
    for f in &files {
      assert!(f.url.starts_with("https://"), "{}", f.url);
      assert_eq!(f.sha256.len(), 64);
      if f.url.contains("huggingface.co") {
        assert!(f.url.contains("/resolve/2bda32ec70b097a55adaa07d9a7173915b43cc78/"), "{}", f.url);
      }
    }
  }
}
