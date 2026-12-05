//! Dictation in any app: the dictate shortcut registered system-wide (Settings › Dictation). Its
//! presses go to the main window, whose store does the dictation as in a note; the text then goes
//! to the app in front through the clipboard and a ⌘V, the clipboard put back after. A small
//! floating panel (`dictation-hud.html`) shows what is going on without taking the keyboard.
//!
//! On Windows the same goes through the Win32 clipboard and a Ctrl+V sent with SendInput.
//! ponytail: Linux has no typing into other apps yet; there `dictation_paste` refuses and the window
//! leaves the text to copy. Upgrade path: the portal's RemoteDesktop keyboard on Wayland.

// panel_event! wants its callbacks spelled `-> ()`.
#![allow(clippy::unused_unit)]

use std::sync::Mutex;

use serde_json::json;
use tauri::{AppHandle, Emitter, Manager, Runtime, State, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Shortcut, ShortcutState};

const HUD: &str = "dictation-hud";
/// Room under the panel: above the Dock or the taskbar.
const HUD_BOTTOM: f64 = 96.0;

#[cfg(target_os = "macos")]
tauri_nspanel::tauri_panel! {
  panel!(HudPanel {
    config: {
      can_become_key_window: false,
      is_floating_panel: true
    }
  })
}

/// The system-wide dictate shortcut when on, and whether Esc is taken while a dictation shows.
#[derive(Default)]
pub struct Anywhere {
  shortcut: Mutex<Option<Shortcut>>,
  escape: Mutex<bool>,
}

fn escape() -> Shortcut {
  Shortcut::new(None, Code::Escape)
}

pub fn setup(app: &AppHandle) -> tauri::Result<()> {
  app.manage(Anywhere::default());
  let builder = WebviewWindowBuilder::new(app, HUD, WebviewUrl::App("dictation-hud.html".into()))
    .title("Annoto dictation")
    .inner_size(320.0, 56.0)
    .resizable(false)
    .decorations(false)
    .transparent(true)
    .shadow(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .focused(false)
    .visible(false);
  // Never the active window: a click on it keeps the keyboard where it was (WS_EX_NOACTIVATE).
  #[cfg(windows)]
  let builder = builder.focusable(false);
  let window = builder.build()?;
  #[cfg(target_os = "macos")]
  {
    use tauri_nspanel::{CollectionBehavior, PanelLevel, StyleMask, WebviewWindowExt};
    let panel = window.to_panel::<HudPanel>()?;
    if let Err(e) = panel.add_style_mask(StyleMask::empty().nonactivating_panel().into()) {
      log::error!("dictation panel stays activating: {e:?}");
    }
    panel.set_level(PanelLevel::Floating.value());
    panel.set_collection_behavior(CollectionBehavior::new().can_join_all_spaces().full_screen_auxiliary().value());
  }
  #[cfg(not(target_os = "macos"))]
  drop(window);
  Ok(())
}

/// The global-shortcut plugin's events that are dictation's: the shortcut (press and release, with
/// where the keyboard was) and Esc while a dictation shows. False for the others (the launcher's).
pub fn handle<R: Runtime>(app: &AppHandle<R>, shortcut: &Shortcut, state: ShortcutState) -> bool {
  let Some(anywhere) = app.try_state::<Anywhere>() else { return false };
  if *shortcut == escape() && *anywhere.escape.lock().unwrap_or_else(|e| e.into_inner()) {
    if state == ShortcutState::Pressed {
      let _ = app.emit_to("main", "dictation://escape", ());
    }
    return true;
  }
  if anywhere.shortcut.lock().unwrap_or_else(|e| e.into_inner()).as_ref() != Some(shortcut) {
    return false;
  }
  let (in_annoto, front) = keyboard_at(app);
  let _ = app.emit_to("main", "dictation://anywhere", json!({ "pressed": state == ShortcutState::Pressed, "inAnnoto": in_annoto, "app": front }));
  true
}

/// Where the keyboard is: Annoto's main window, or (when not) the app in front.
pub fn keyboard_at<R: Runtime>(app: &AppHandle<R>) -> (bool, Option<serde_json::Value>) {
  let in_annoto = app.get_webview_window("main").and_then(|w| w.is_focused().ok()).unwrap_or(false);
  (in_annoto, if in_annoto { None } else { front_app() })
}

/// Turns dictation in any app on (`accelerator`, as Settings › Keyboard writes it) or off (None).
/// Another app holding the keys keeps it off and says so.
#[tauri::command]
pub fn dictation_anywhere(app: AppHandle, state: State<'_, Anywhere>, accelerator: Option<String>) -> Result<(), String> {
  let next = accelerator.map(|a| a.parse::<Shortcut>().map_err(|e| format!("Not a shortcut: {e}"))).transpose()?;
  let mut current = state.shortcut.lock().map_err(|_| "Dictation is busy".to_string())?;
  if *current == next {
    return Ok(());
  }
  let shortcuts = app.global_shortcut();
  if let Some(old) = current.take() {
    let _ = shortcuts.unregister(old);
  }
  if let Some(new) = next {
    shortcuts.register(new).map_err(|e| format!("Another app uses these keys ({e})"))?;
    *current = Some(new);
  }
  Ok(())
}

/// Lets go of the system-wide keys while Settings › Keyboard listens for new ones, and takes them back.
#[tauri::command]
pub fn dictation_anywhere_suspend(app: AppHandle, state: State<'_, Anywhere>, suspended: bool) -> Result<(), String> {
  let Some(current) = *state.shortcut.lock().map_err(|_| "Dictation is busy".to_string())? else { return Ok(()) };
  let shortcuts = app.global_shortcut();
  if suspended {
    let _ = shortcuts.unregister(current);
  } else if !shortcuts.is_registered(current) {
    shortcuts.register(current).map_err(|e| format!("Another app uses these keys ({e})"))?;
  }
  Ok(())
}

/// Shows the floating panel over the app in front (and takes Esc to cancel), or hides it.
#[tauri::command]
pub fn dictation_hud(app: AppHandle, state: State<'_, Anywhere>, visible: bool) {
  let mut escape_on = state.escape.lock().unwrap_or_else(|e| e.into_inner());
  if visible && !*escape_on {
    *escape_on = app.global_shortcut().register(escape()).is_ok();
  } else if !visible && *escape_on {
    let _ = app.global_shortcut().unregister(escape());
    *escape_on = false;
  }
  let Some(w) = app.get_webview_window(HUD) else { return };
  if !visible {
    #[cfg(target_os = "macos")]
    if let Ok(panel) = tauri_nspanel::ManagerExt::get_webview_panel(&app, HUD) {
      return panel.hide();
    }
    #[cfg(windows)]
    win::show(&w, false);
    #[cfg(not(windows))]
    let _ = w.hide();
    return;
  }
  place(&app, &w);
  #[cfg(target_os = "macos")]
  if let Ok(panel) = tauri_nspanel::ManagerExt::get_webview_panel(&app, HUD) {
    return panel.show();
  }
  #[cfg(windows)]
  win::show(&w, true);
  #[cfg(not(windows))]
  let _ = w.show();
}

/// The panel hugs the pill the page draws, bottom-centred on the screen under the cursor.
#[tauri::command]
pub fn dictation_hud_fit(app: AppHandle, width: f64, height: f64) {
  let Some(w) = app.get_webview_window(HUD) else { return };
  let _ = w.set_size(tauri::LogicalSize::new(width.clamp(120.0, 640.0), height.clamp(40.0, 320.0)));
  place(&app, &w);
}

fn place<R: Runtime>(app: &AppHandle<R>, w: &tauri::WebviewWindow<R>) {
  let monitor = app
    .cursor_position()
    .ok()
    .and_then(|p| app.monitor_from_point(p.x, p.y).ok().flatten())
    .or_else(|| w.primary_monitor().ok().flatten());
  let (Some(m), Ok(size)) = (monitor, w.outer_size()) else { return };
  let (origin, area) = (m.position(), m.size());
  let x = origin.x + (area.width as i32 - size.width as i32) / 2;
  let y = origin.y + area.height as i32 - size.height as i32 - (HUD_BOTTOM * m.scale_factor()) as i32;
  let _ = w.set_position(tauri::PhysicalPosition::new(x, y));
}

/// How the text reached the app in front: typed (pasted), or only put on the clipboard because
/// Annoto may not send keys (Accessibility not allowed).
#[derive(serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Pasted {
  Pasted,
  Copied,
}

/// Puts `text` into the app in front as if typed.
#[tauri::command]
pub async fn dictation_paste(app: AppHandle, text: String) -> Result<Pasted, String> {
  paste::paste(&app, &text).await
}

/// Whether Annoto may send keys to other apps (macOS Accessibility; Windows asks nothing); `ask`
/// shows the system's prompt.
#[tauri::command]
pub fn dictation_can_type(ask: bool) -> bool {
  paste::trusted(ask)
}

/// The app in front: its bundle id (macOS) or program file (Windows, `slack.exe`) and name, for the
/// writing style: chat, email, notes.
fn front_app() -> Option<serde_json::Value> {
  #[cfg(target_os = "macos")]
  {
    let front = objc2_app_kit::NSWorkspace::sharedWorkspace().frontmostApplication()?;
    let id = front.bundleIdentifier().map(|s| s.to_string());
    let name = front.localizedName().map(|s| s.to_string());
    Some(json!({ "id": id, "name": name }))
  }
  #[cfg(windows)]
  {
    let exe = win::front_exe()?;
    let name = exe.strip_suffix(".exe").unwrap_or(&exe).to_string();
    Some(json!({ "id": exe, "name": name }))
  }
  #[cfg(not(any(target_os = "macos", windows)))]
  None
}

#[cfg(target_os = "macos")]
mod paste {
  use super::*;
  use objc2::rc::Retained;
  use objc2_app_kit::{NSPasteboard, NSPasteboardTypeString};
  use objc2_foundation::{NSData, NSString};
  use std::ffi::c_void;
  use std::time::Duration;

  /// Long enough for the app in front to read the clipboard after the ⌘V.
  const RESTORE_AFTER: Duration = Duration::from_millis(600);
  /// The V key's position: V on QWERTY, QWERTZ and AZERTY. ponytail: Dvorak puts another letter here.
  const KEY_V: u16 = 9;
  const FLAG_COMMAND: u64 = 0x0010_0000;
  const HID_EVENT_TAP: u32 = 0;

  #[link(name = "CoreGraphics", kind = "framework")]
  extern "C" {
    fn CGEventCreateKeyboardEvent(source: *const c_void, key: u16, down: bool) -> *mut c_void;
    fn CGEventSetFlags(event: *mut c_void, flags: u64);
    fn CGEventPost(tap: u32, event: *mut c_void);
  }
  #[link(name = "CoreFoundation", kind = "framework")]
  extern "C" {
    fn CFRelease(cf: *const c_void);
  }
  #[link(name = "ApplicationServices", kind = "framework")]
  extern "C" {
    fn AXIsProcessTrusted() -> bool;
    fn AXIsProcessTrustedWithOptions(options: *const c_void) -> bool;
  }

  pub fn trusted(ask: bool) -> bool {
    if !ask {
      // SAFETY: a plain query with no arguments.
      return unsafe { AXIsProcessTrusted() };
    }
    use objc2_foundation::{NSDictionary, NSNumber};
    let key = NSString::from_str("AXTrustedCheckOptionPrompt");
    let yes = NSNumber::new_bool(true);
    let options = NSDictionary::from_slices(&[&*key], &[&*yes]);
    // SAFETY: an NSDictionary is a CFDictionary (toll-free bridged); it outlives the call.
    unsafe { AXIsProcessTrustedWithOptions(Retained::as_ptr(&options).cast()) }
  }

  /// What the clipboard held (its first item, every type), to put back after the paste.
  /// ponytail: a clipboard of several items (files from Finder) comes back as its first one.
  pub fn save(pb: &NSPasteboard) -> Vec<(Retained<NSString>, Retained<NSData>)> {
    let Some(types) = pb.types() else { return Vec::new() };
    types.iter().filter_map(|t| pb.dataForType(&t).map(|d| (t, d))).collect()
  }

  pub fn restore(pb: &NSPasteboard, saved: &[(Retained<NSString>, Retained<NSData>)]) {
    pb.clearContents();
    for (t, d) in saved {
      pb.setData_forType(Some(d), t);
    }
  }

  /// Puts `text` alone on `pb`; returns its change count, to know later if someone copied since.
  pub fn put(pb: &NSPasteboard, text: &str) -> isize {
    pb.clearContents();
    // SAFETY: AppKit's pasteboard type names are immutable framework statics.
    pb.setString_forType(&NSString::from_str(text), unsafe { NSPasteboardTypeString });
    pb.changeCount()
  }

  fn command_v() {
    // SAFETY: CoreGraphics creates and posts its own event objects; each is released once posted.
    unsafe {
      for down in [true, false] {
        let event = CGEventCreateKeyboardEvent(std::ptr::null(), KEY_V, down);
        if event.is_null() {
          continue;
        }
        CGEventSetFlags(event, FLAG_COMMAND);
        CGEventPost(HID_EVENT_TAP, event);
        CFRelease(event);
      }
    }
  }

  pub async fn paste(_app: &AppHandle, text: &str) -> Result<Pasted, String> {
    // AppKit objects are not Send: the whole paste runs on one blocking thread.
    let text = text.to_string();
    tauri::async_runtime::spawn_blocking(move || paste_now(&text)).await.map_err(|e| e.to_string())
  }

  fn paste_now(text: &str) -> Pasted {
    let pb = NSPasteboard::generalPasteboard();
    let saved = save(&pb);
    let ours = put(&pb, text);
    if !trusted(false) {
      // The text stays on the clipboard for the person to paste.
      return Pasted::Copied;
    }
    command_v();
    std::thread::sleep(RESTORE_AFTER);
    // Something copied since is the person's: leave it.
    if pb.changeCount() == ours {
      restore(&pb, &saved);
    }
    Pasted::Pasted
  }

  #[cfg(test)]
  mod tests {
    use super::*;

    #[test]
    fn the_clipboard_comes_back_as_it_was() {
      // A private pasteboard: the person's clipboard is never touched by a test.
      let pb = NSPasteboard::pasteboardWithName(&NSString::from_str("app.annoto.test.dictation"));
      let html = NSString::from_str("public.html");
      pb.clearContents();
      pb.setString_forType(&NSString::from_str("before"), unsafe { NSPasteboardTypeString });
      pb.setData_forType(Some(&NSData::with_bytes(b"<b>before</b>")), &html);
      let saved = save(&pb);
      let ours = put(&pb, "dictated");
      assert_eq!(pb.stringForType(unsafe { NSPasteboardTypeString }).unwrap().to_string(), "dictated");
      assert_eq!(pb.changeCount(), ours);
      restore(&pb, &saved);
      assert_eq!(pb.stringForType(unsafe { NSPasteboardTypeString }).unwrap().to_string(), "before");
      assert_eq!(pb.dataForType(&html).unwrap().to_vec(), b"<b>before</b>");
    }
  }
}

#[cfg(not(any(target_os = "macos", windows)))]
mod paste {
  use super::*;

  pub fn trusted(_ask: bool) -> bool {
    false
  }

  pub async fn paste(_app: &AppHandle, _text: &str) -> Result<Pasted, String> {
    Err("Dictation into other apps isn't available on this computer yet.".into())
  }
}

/// Windows: the panel shown without taking the keyboard, the program in front, and the paste.
#[cfg(windows)]
mod win {
  use super::*;
  use std::time::Duration;
  use windows_sys::Win32::Foundation::{CloseHandle, GlobalFree, HWND};
  use windows_sys::Win32::System::DataExchange::{
    CloseClipboard, CountClipboardFormats, EmptyClipboard, GetClipboardData, GetClipboardSequenceNumber, OpenClipboard,
    RegisterClipboardFormatW, SetClipboardData,
  };
  use windows_sys::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalSize, GlobalUnlock, GMEM_MOVEABLE, GMEM_ZEROINIT};
  use windows_sys::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION};
  use windows_sys::Win32::UI::Input::KeyboardAndMouse::{SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VK_CONTROL};
  use windows_sys::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId, ShowWindow, SW_HIDE, SW_SHOWNOACTIVATE};

  const CF_UNICODETEXT: u32 = 13;
  const VK_V: u16 = 0x56;
  /// Long enough for the app in front to read the clipboard after the Ctrl+V (as on macOS).
  const RESTORE_AFTER: Duration = Duration::from_millis(600);

  /// tao shows a window with SW_SHOW, which activates it: the paste would land in the panel.
  /// Both ways go through ShowWindow. ponytail: tao keeps believing the panel hidden, so a window flag
  /// changed through tao after it is built (always on top, resizable, decorations) would hide it.
  pub fn show<R: Runtime>(w: &tauri::WebviewWindow<R>, visible: bool) {
    let Ok(hwnd) = w.hwnd() else { return };
    // SAFETY: a window handle this process owns, for as long as the window lives.
    unsafe { ShowWindow(hwnd.0 as HWND, if visible { SW_SHOWNOACTIVATE } else { SW_HIDE }) };
  }

  /// The program file of the window in front, lower-case: `slack.exe`.
  /// ponytail: Store apps run inside applicationframehost.exe and read as notes.
  pub fn front_exe() -> Option<String> {
    // SAFETY: plain queries; the process handle is closed before returning.
    unsafe {
      let window = GetForegroundWindow();
      let mut pid = 0u32;
      if window.is_null() || GetWindowThreadProcessId(window, &mut pid) == 0 || pid == 0 {
        return None;
      }
      let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
      if process.is_null() {
        return None;
      }
      let mut path = [0u16; 1024];
      let mut len = path.len() as u32;
      let ok = QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, path.as_mut_ptr(), &mut len);
      CloseHandle(process);
      if ok == 0 {
        return None;
      }
      let path = String::from_utf16_lossy(&path[..len as usize]);
      path.rsplit('\\').next().map(str::to_lowercase)
    }
  }

  /// The clipboard, open for this block and closed when it ends. Another program may hold it a moment.
  struct Clipboard;

  impl Clipboard {
    fn open(owner: HWND) -> Option<Self> {
      for _ in 0..10 {
        // SAFETY: `owner` is the panel's window; a null one would make SetClipboardData fail after EmptyClipboard.
        if unsafe { OpenClipboard(owner) } != 0 {
          return Some(Clipboard);
        }
        std::thread::sleep(Duration::from_millis(20));
      }
      None
    }
  }

  impl Drop for Clipboard {
    fn drop(&mut self) {
      // SAFETY: only built by a successful OpenClipboard.
      unsafe { CloseClipboard() };
    }
  }

  fn read_text(owner: HWND) -> Option<String> {
    let _open = Clipboard::open(owner)?;
    // SAFETY: the clipboard is open; the memory is locked while read and the read stops at its size.
    unsafe {
      let data = GetClipboardData(CF_UNICODETEXT);
      if data.is_null() {
        return None;
      }
      let ptr = GlobalLock(data) as *const u16;
      if ptr.is_null() {
        return None;
      }
      let units = std::slice::from_raw_parts(ptr, GlobalSize(data) / 2);
      let end = units.iter().position(|&u| u == 0).unwrap_or(units.len());
      let text = String::from_utf16_lossy(&units[..end]);
      GlobalUnlock(data);
      Some(text)
    }
  }

  /// What the clipboard held before the dictation.
  enum Saved {
    Text(String),
    Empty,
    /// An image or files, which don't come back. ponytail: as on macOS, only text is put back.
    Other,
  }

  fn save(owner: HWND) -> Saved {
    // SAFETY: a plain query.
    if unsafe { CountClipboardFormats() } == 0 {
      return Saved::Empty;
    }
    read_text(owner).map_or(Saved::Other, Saved::Text)
  }

  /// Keeps what Annoto puts on the clipboard out of Windows' clipboard history and cloud sync (Win+V):
  /// a dictation, or the person's text put back, is not a new copy. Called with the clipboard open.
  unsafe fn exclude_from_history() {
    let name: Vec<u16> = "ExcludeClipboardContentFromMonitorProcessing\0".encode_utf16().collect();
    let format = RegisterClipboardFormatW(name.as_ptr());
    if format == 0 {
      return;
    }
    let block = GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, 4);
    if !block.is_null() && SetClipboardData(format, block).is_null() {
      GlobalFree(block);
    }
  }

  /// Puts `text` alone on the clipboard; returns its sequence number, to know later if someone copied since.
  fn write_text(owner: HWND, text: &str) -> Result<u32, String> {
    let wide: Vec<u16> = text.encode_utf16().chain(std::iter::once(0)).collect();
    let open = Clipboard::open(owner).ok_or("Another program is holding the clipboard")?;
    // SAFETY: the clipboard is open; the block is sized for `wide` and owned by the system once set.
    unsafe {
      let block = GlobalAlloc(GMEM_MOVEABLE, wide.len() * 2);
      if block.is_null() {
        return Err("No memory for the clipboard".into());
      }
      let ptr = GlobalLock(block) as *mut u16;
      if ptr.is_null() {
        GlobalFree(block);
        return Err("No memory for the clipboard".into());
      }
      std::ptr::copy_nonoverlapping(wide.as_ptr(), ptr, wide.len());
      GlobalUnlock(block);
      EmptyClipboard();
      if SetClipboardData(CF_UNICODETEXT, block).is_null() {
        GlobalFree(block);
        return Err("The clipboard refused the text".into());
      }
      exclude_from_history();
    }
    drop(open);
    // SAFETY: a plain query.
    Ok(unsafe { GetClipboardSequenceNumber() })
  }

  fn key(vk: u16, up: bool) -> INPUT {
    let flags = if up { KEYEVENTF_KEYUP } else { 0 };
    INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: vk, wScan: 0, dwFlags: flags, time: 0, dwExtraInfo: 0 } } }
  }

  /// Ctrl+V to the window in front. False when Windows refused it (an app running as administrator).
  /// ponytail: Shift or Alt still held turn it into another shortcut; by then the dictate keys are up.
  fn ctrl_v() -> bool {
    let keys = [key(VK_CONTROL, false), key(VK_V, false), key(VK_V, true), key(VK_CONTROL, true)];
    // SAFETY: four well-formed keyboard inputs, with their struct size.
    unsafe { SendInput(keys.len() as u32, keys.as_ptr(), std::mem::size_of::<INPUT>() as i32) as usize == keys.len() }
  }

  /// The paste, the clipboard put back after: its text, or empty as it was.
  pub fn paste_now(owner: HWND, text: &str) -> Result<Pasted, String> {
    let saved = save(owner);
    let ours = write_text(owner, text)?;
    if !ctrl_v() {
      // The text stays on the clipboard for the person to paste.
      return Ok(Pasted::Copied);
    }
    std::thread::sleep(RESTORE_AFTER);
    // Something copied since is the person's: leave it.
    // SAFETY: a plain query.
    if unsafe { GetClipboardSequenceNumber() } != ours {
      return Ok(Pasted::Pasted);
    }
    match saved {
      Saved::Text(text) => {
        let _ = write_text(owner, &text);
      }
      Saved::Empty => {
        if let Some(_open) = Clipboard::open(owner) {
          // SAFETY: the clipboard is open.
          unsafe { EmptyClipboard() };
        }
      }
      Saved::Other => {}
    }
    Ok(Pasted::Pasted)
  }
}

#[cfg(windows)]
mod paste {
  use super::*;

  /// Windows asks no permission to send keys to other programs.
  pub fn trusted(_ask: bool) -> bool {
    true
  }

  pub async fn paste(app: &AppHandle, text: &str) -> Result<Pasted, String> {
    let hud = app.get_webview_window(HUD).ok_or("The dictation panel is missing")?;
    // A window handle is not Send: it crosses to the blocking thread as a number.
    let owner = hud.hwnd().map_err(|e| e.to_string())?.0 as usize;
    let text = text.to_string();
    tauri::async_runtime::spawn_blocking(move || win::paste_now(owner as windows_sys::Win32::Foundation::HWND, &text))
      .await
      .map_err(|e| e.to_string())?
  }
}
