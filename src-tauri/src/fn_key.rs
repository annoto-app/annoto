//! fn (🌐) on its own as a shortcut, macOS only. Carbon's hot keys (under tauri-plugin-global-shortcut)
//! can't take it and WebKit never hands it to the page, so AppKit event monitors watch it: one in
//! Annoto's own windows (no permission needed), one in every other app (heard only with Accessibility
//! allowed). Each change goes to the main window, whose keymap says what fn does
//! (src/lib/keymap/fnKey.ts): "down", "up" when let go with no other key, "cancel" when another key
//! joined it (fn+← is Home, fn+F is full screen).

use tauri::AppHandle;

pub fn setup(app: &AppHandle) {
  #[cfg(target_os = "macos")]
  mac::watch(app.clone());
  #[cfg(not(target_os = "macos"))]
  let _ = app;
}

#[cfg(target_os = "macos")]
mod mac {
  use std::cell::Cell;
  use std::ptr::NonNull;
  use std::rc::Rc;

  use block2::RcBlock;
  use objc2_app_kit::{NSEvent, NSEventMask, NSEventModifierFlags, NSEventType};
  use serde_json::json;
  use tauri::{AppHandle, Emitter};

  /// kVK_Function, and the 🌐 key's code on some newer keyboards.
  const FN_CODES: [u16; 2] = [63, 179];

  #[derive(Clone, Copy, PartialEq, Debug)]
  enum State {
    Up,
    Down,
    /// Held, but another key joined it: letting go says nothing.
    Spent,
  }

  /// What came in: fn's own change (held or not), or another key going down.
  enum Seen {
    Fn(bool),
    Key,
  }

  /// The next state, and what to tell the main window.
  fn step(now: State, seen: Seen) -> (State, Option<&'static str>) {
    match (now, seen) {
      (State::Up, Seen::Fn(true)) => (State::Down, Some("down")),
      (State::Down, Seen::Fn(false)) => (State::Up, Some("up")),
      (State::Spent, Seen::Fn(false)) => (State::Up, None),
      (State::Down, Seen::Key) => (State::Spent, Some("cancel")),
      (now, _) => (now, None),
    }
  }

  pub fn watch(app: AppHandle) {
    // Both monitors run on the main thread, one event at a time: a Cell is enough.
    let state = Rc::new(Cell::new(State::Up));
    let mask = NSEventMask::FlagsChanged | NSEventMask::KeyDown;
    let (theirs, their_state) = (app.clone(), state.clone());
    let global = RcBlock::new(move |e: NonNull<NSEvent>| {
      // SAFETY: AppKit hands the monitor a live event for the length of the call.
      on_event(&theirs, &their_state, unsafe { e.as_ref() });
    });
    let local = RcBlock::new(move |e: NonNull<NSEvent>| -> *mut NSEvent {
      // SAFETY: as above; the event is handed back untouched, so it still reaches the window.
      on_event(&app, &state, unsafe { e.as_ref() });
      e.as_ptr()
    });
    // Monitors last as long as the app: their tokens are never given back to removeMonitor.
    match NSEvent::addGlobalMonitorForEventsMatchingMask_handler(mask, &global) {
      Some(token) => std::mem::forget(token),
      None => log::warn!("fn key: no monitor for other apps"),
    }
    // SAFETY: the block returns the event it was given, a valid pointer.
    match unsafe { NSEvent::addLocalMonitorForEventsMatchingMask_handler(mask, &local) } {
      Some(token) => std::mem::forget(token),
      None => log::warn!("fn key: no monitor in Annoto"),
    }
  }

  fn on_event(app: &AppHandle, state: &Cell<State>, event: &NSEvent) {
    let seen = match event.r#type() {
      // Only fn's own change: an arrow key's events carry the Function flag too.
      NSEventType::FlagsChanged if FN_CODES.contains(&event.keyCode()) => Seen::Fn(event.modifierFlags().contains(NSEventModifierFlags::Function)),
      NSEventType::KeyDown => Seen::Key,
      _ => return,
    };
    let (next, say) = step(state.get(), seen);
    state.set(next);
    let Some(say) = say else { return };
    let (in_annoto, front) = if say == "down" { crate::anywhere::keyboard_at(app) } else { (false, None) };
    let _ = app.emit_to("main", "keys://fn", json!({ "state": say, "inAnnoto": in_annoto, "app": front }));
  }

  #[cfg(test)]
  mod tests {
    use super::*;

    #[test]
    fn fn_alone_is_down_then_up_and_another_key_spends_it() {
      let run = |seen: Vec<Seen>| seen.into_iter().fold((State::Up, vec![]), |(s, mut said), x| {
        let (next, say) = step(s, x);
        said.extend(say);
        (next, said)
      });
      assert_eq!(run(vec![Seen::Fn(true), Seen::Fn(false)]), (State::Up, vec!["down", "up"]));
      // fn+← (Home): dropped once, and letting go says nothing.
      assert_eq!(run(vec![Seen::Fn(true), Seen::Key, Seen::Key, Seen::Fn(false)]), (State::Up, vec!["down", "cancel"]));
      // Typing with fn up is none of fn's business.
      assert_eq!(run(vec![Seen::Key, Seen::Fn(false)]), (State::Up, vec![]));
    }
  }
}
