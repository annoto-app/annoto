//! Quick-actions launcher: a second, frameless window (`launcher.html`) toggled by a
//! global shortcut. Its actions go to the main window, whose store does every write
//! (src/lib/launcher/, src/launcher/).
//!
//! On macOS the window becomes a non-activating NSPanel (like Spotlight): it takes the
//! keyboard without activating Annoto, so closing it hands focus straight back to the
//! app the user was in.

// panel_event! wants its callbacks spelled `-> ()`.
#![allow(clippy::unused_unit)]

use std::process::Command;
use std::sync::Mutex;
use tauri::ipc::Response;
use tauri::{AppHandle, Emitter, Manager, Runtime, State, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

const LABEL: &str = "launcher";
/// Spotlight-like geometry: a fixed-width window whose top sits this far down the screen;
/// the page reports its height (`launcher_fit`) so the window hugs the content. The window
/// is clear and the page draws opaque rounded cards (plus their shadow) inside it.
const WIDTH: f64 = 760.0;
const TOP_FRACTION: f64 = 0.22;

#[cfg(target_os = "macos")]
tauri_nspanel::tauri_panel! {
  panel!(LauncherPanel {
    config: {
      can_become_key_window: true,
      is_floating_panel: true
    }
  })

  // Native key-window changes: tao's focus events misreport a non-activating panel.
  panel_event!(LauncherPanelEvents {
    window_did_become_key(notification: &NSNotification) -> (),
    window_did_resign_key(notification: &NSNotification) -> ()
  })
}

pub fn plugin<R: Runtime>() -> tauri::plugin::TauriPlugin<R> {
  tauri_plugin_global_shortcut::Builder::new()
    .with_handler(|app, shortcut, event| {
      // The same plugin carries dictation's system-wide keys (src/anywhere.rs).
      if crate::anywhere::handle(app, shortcut, event.state) {
        return;
      }
      if event.state == ShortcutState::Pressed {
        toggle(app);
      }
    })
    .build()
}

pub fn setup(app: &AppHandle) -> tauri::Result<()> {
  // The shortcut and its state come before the window: building it lets the main window's commands
  // run (see lib.rs), and launcher_set_shortcut needs LauncherShortcut managed.
  // The default (⌘⌥A, Win+Alt+A elsewhere: keymap.ts); the main window swaps in the person's own
  // (Settings › Keyboard) as it loads.
  let shortcut = Shortcut::new(Some(Modifiers::SUPER | Modifiers::ALT), Code::KeyA);
  if let Err(e) = app.global_shortcut().register(shortcut) {
    log::warn!("launcher shortcut ⌘⌥A unavailable: {e}");
  }
  app.manage(LauncherShortcut(Mutex::new(Some(shortcut))));
  let window = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("launcher.html".into()))
    .title("Annoto quick actions")
    .inner_size(WIDTH, 104.0)
    .resizable(false)
    .decorations(false)
    // Clear window so the cards' rounded corners and shadow are real, not a square frame.
    .transparent(true)
    .shadow(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .visible(false)
    .build()?;
  #[cfg(target_os = "macos")]
  {
    use tauri_nspanel::{CollectionBehavior, PanelLevel, StyleMask, WebviewWindowExt};
    let panel = window.to_panel::<LauncherPanel>()?;
    if let Err(e) = panel.add_style_mask(StyleMask::empty().nonactivating_panel().into()) {
      log::error!("launcher panel stays activating: {e:?}");
    }
    panel.set_level(PanelLevel::Floating.value());
    panel.set_collection_behavior(CollectionBehavior::new().can_join_all_spaces().full_screen_auxiliary().value());
    // The page decides whether losing key means closing (not during a file dialog or a recording).
    let events = LauncherPanelEvents::new();
    let (a, b) = (app.clone(), app.clone());
    events.window_did_become_key(move |_| {
      let _ = a.emit_to(LABEL, "launcher://key", true);
    });
    events.window_did_resign_key(move |_| {
      let _ = b.emit_to(LABEL, "launcher://key", false);
    });
    panel.set_event_handler(Some(events.as_ref()));
  }
  #[cfg(not(target_os = "macos"))]
  drop(window);
  Ok(())
}

/// The shortcut that opens the launcher now; None while it is fn, which the main window watches (src/fn_key.rs).
pub struct LauncherShortcut(Mutex<Option<Shortcut>>);

/// Lets go of the launcher's shortcut while Settings › Keyboard listens for a new one (so pressing
/// the current keys reaches the page instead of opening the launcher), and takes it back after.
#[tauri::command]
pub fn launcher_suspend_shortcut(app: AppHandle, state: State<'_, LauncherShortcut>, suspended: bool) -> Result<(), String> {
  let Some(current) = *state.0.lock().map_err(|_| "The launcher is busy".to_string())? else { return Ok(()) };
  let shortcuts = app.global_shortcut();
  if suspended {
    let _ = shortcuts.unregister(current);
  } else if !shortcuts.is_registered(current) {
    shortcuts.register(current).map_err(|e| format!("Another app uses it ({e})"))?;
  }
  Ok(())
}

/// Moves the launcher to `accelerator` ("CommandOrControl+alt+KeyA", "super+alt+KeyA"), or lets go
/// of its keys for fn (None). Another app holding the new ones keeps the old and says so.
#[tauri::command]
pub fn launcher_set_shortcut(app: AppHandle, state: State<'_, LauncherShortcut>, accelerator: Option<String>) -> Result<(), String> {
  let next = accelerator.map(|a| a.parse::<Shortcut>().map_err(|e| format!("Not a shortcut: {e}"))).transpose()?;
  let mut current = state.0.lock().map_err(|_| "The launcher is busy".to_string())?;
  if *current == next {
    return Ok(());
  }
  let shortcuts = app.global_shortcut();
  if let Some(old) = *current {
    let _ = shortcuts.unregister(old);
  }
  if let Some(new) = next {
    if let Err(e) = shortcuts.register(new) {
      if let Some(old) = *current {
        let _ = shortcuts.register(old);
      }
      return Err(format!("Another app uses it ({e})"));
    }
  }
  *current = next;
  Ok(())
}

fn toggle<R: Runtime>(app: &AppHandle<R>) {
  let visible = app.get_webview_window(LABEL).and_then(|w| w.is_visible().ok()).unwrap_or(false);
  if visible {
    hide(app);
  } else {
    show(app);
  }
}

/// Horizontally centred on the screen under the cursor, top at TOP_FRACTION of its height.
fn place<R: Runtime>(app: &AppHandle<R>, w: &tauri::WebviewWindow<R>) {
  let monitor = app
    .cursor_position()
    .ok()
    .and_then(|p| app.monitor_from_point(p.x, p.y).ok().flatten())
    .or_else(|| w.primary_monitor().ok().flatten());
  let (Some(m), Ok(size)) = (monitor, w.outer_size()) else { return };
  let (origin, area) = (m.position(), m.size());
  let x = origin.x + (area.width as i32 - size.width as i32) / 2;
  let y = origin.y + (area.height as f64 * TOP_FRACTION) as i32;
  let _ = w.set_position(tauri::PhysicalPosition::new(x, y));
}

fn show<R: Runtime>(app: &AppHandle<R>) {
  let Some(w) = app.get_webview_window(LABEL) else { return };
  place(app, &w);
  #[cfg(target_os = "macos")]
  if let Ok(panel) = tauri_nspanel::ManagerExt::get_webview_panel(app, LABEL) {
    return panel.show_and_make_key();
  }
  let _ = w.show();
  let _ = w.set_focus();
}

fn hide<R: Runtime>(app: &AppHandle<R>) {
  #[cfg(target_os = "macos")]
  if let Ok(panel) = tauri_nspanel::ManagerExt::get_webview_panel(app, LABEL) {
    return panel.hide();
  }
  // ponytail: elsewhere focus doesn't go back to the previous app by itself
  if let Some(w) = app.get_webview_window(LABEL) {
    let _ = w.hide();
  }
}

/// Resize the glass to the page's content height, keeping the top edge where it is
/// (AppKit resizes from the bottom-left corner).
#[tauri::command]
pub fn launcher_fit<R: Runtime>(app: AppHandle<R>, height: f64) {
  let Some(w) = app.get_webview_window(LABEL) else { return };
  let top_left = w.outer_position();
  let _ = w.set_size(tauri::LogicalSize::new(WIDTH, height.clamp(56.0, 640.0)));
  if let Ok(p) = top_left {
    let _ = w.set_position(p);
  }
}

#[tauri::command]
pub fn launcher_show<R: Runtime>(app: AppHandle<R>) {
  show(&app);
}

#[tauri::command]
pub fn launcher_hide<R: Runtime>(app: AppHandle<R>) {
  hide(&app);
}

/// fn as the launcher's key: the main window hears the tap (src/lib/keymap/fnKey.ts).
#[tauri::command]
pub fn launcher_toggle<R: Runtime>(app: AppHandle<R>) {
  toggle(&app);
}

/// The clipboard's image as PNG or TIFF bytes (empty = none). Read natively: WebKit's
/// `navigator.clipboard.read()` needs a click on its "Paste" bubble.
#[tauri::command]
pub fn launcher_clipboard_image() -> Response {
  #[cfg(target_os = "macos")]
  {
    use objc2_app_kit::{NSPasteboard, NSPasteboardTypePNG, NSPasteboardTypeTIFF};
    let pb = NSPasteboard::generalPasteboard();
    // SAFETY: AppKit's pasteboard type names are immutable framework statics.
    let (png, tiff) = unsafe { (NSPasteboardTypePNG, NSPasteboardTypeTIFF) };
    let data = pb.dataForType(png).or_else(|| pb.dataForType(tiff));
    Response::new(data.map(|d| d.to_vec()).unwrap_or_default())
  }
  #[cfg(not(target_os = "macos"))]
  Response::new(Vec::new())
}

/// macOS interactive area capture, launcher out of the way. Empty body = cancelled (Esc).
#[tauri::command]
pub async fn launcher_screenshot<R: Runtime>(app: AppHandle<R>) -> Result<Response, String> {
  // Async commands run on a tokio worker, and AppKit aborts the app if a window is ordered
  // out off the main thread: hide there, and wait so the panel is gone from the shot.
  let (done, hidden) = std::sync::mpsc::channel();
  let handle = app.clone();
  app
    .run_on_main_thread(move || {
      hide(&handle);
      let _ = done.send(());
    })
    .map_err(|e| e.to_string())?;
  tauri::async_runtime::spawn_blocking(move || {
    hidden.recv().map_err(|e| e.to_string())?;
    capture_area()
  })
  .await
  .map_err(|e| e.to_string())?
  .map(Response::new)
}

#[cfg(target_os = "macos")]
#[link(name = "CoreGraphics", kind = "framework")]
extern "C" {
  fn CGPreflightScreenCaptureAccess() -> bool;
  fn CGRequestScreenCaptureAccess() -> bool;
}

/// screencapture fails with a bare exit 1 without Screen Recording, so ask first.
/// Ad-hoc signed builds lose the grant on every rebuild: macOS sees a new app.
fn check_screen_recording() -> Result<(), String> {
  #[cfg(target_os = "macos")]
  // SAFETY: plain CoreGraphics queries with no arguments or shared state.
  unsafe {
    if !CGPreflightScreenCaptureAccess() {
      CGRequestScreenCaptureAccess();
      return Err(
        "Annoto needs Screen Recording: allow it in System Settings → Privacy & Security, then restart Annoto".into(),
      );
    }
  }
  Ok(())
}

fn capture_area() -> Result<Vec<u8>, String> {
  check_screen_recording()?;
  let path = std::env::temp_dir().join(format!("annoto-shot-{}.png", std::process::id()));
  let _ = std::fs::remove_file(&path);
  let out = Command::new("/usr/sbin/screencapture")
    .args(["-i", "-x"])
    .arg(&path)
    .output()
    .map_err(|e| format!("screencapture: {e}"))?;
  let bytes = std::fs::read(&path).unwrap_or_default();
  let _ = std::fs::remove_file(&path);
  let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
  match (out.status.success(), bytes.is_empty(), stderr.is_empty()) {
    (_, false, _) => Ok(bytes),
    // Esc during the selection: nothing taken, no complaint.
    (true, true, _) | (false, true, true) => Ok(Vec::new()),
    (false, true, false) => Err(format!("screencapture: {stderr}")),
  }
}

#[cfg(test)]
mod shortcut_tests {
  use super::*;

  // keymap.ts toAccelerator writes these: they must read back as the same keys.
  #[test]
  fn settings_accelerators_parse() {
    let default: Shortcut = "super+alt+KeyA".parse().unwrap();
    assert_eq!(default, Shortcut::new(Some(Modifiers::SUPER | Modifiers::ALT), Code::KeyA));
    let other: Shortcut = "super+shift+Comma".parse().unwrap();
    assert_eq!(other, Shortcut::new(Some(Modifiers::SUPER | Modifiers::SHIFT), Code::Comma));
    let digit: Shortcut = "alt+Digit5".parse().unwrap();
    assert_eq!(digit, Shortcut::new(Some(Modifiers::ALT), Code::Digit5));
    // Mod: ⌘ on macOS, Ctrl on Windows and Linux.
    let primary = if cfg!(target_os = "macos") { Modifiers::SUPER } else { Modifiers::CONTROL };
    let ctrl: Shortcut = "CommandOrControl+alt+KeyL".parse().unwrap();
    assert_eq!(ctrl, Shortcut::new(Some(primary | Modifiers::ALT), Code::KeyL));
  }
}
