//! Reminders: a system notification at a to-do's time (tauri-plugin-notification). The window keeps
//! the schedule (src/lib/reminders) and asks for each notification here; a click on one, or on its
//! Snooze buttons, comes back to the window as a `reminders://action` event.
use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Emitter, Runtime};
use tauri_plugin_notification::{Action, ActionPerformed, ActionType, NotificationExt};

/// The buttons a single to-do's notification offers; a summary of several offers none.
const REMINDER_ACTIONS: &str = "reminder";
const SNOOZE_SHORT: &str = "snooze-10";
const SNOOZE_LONG: &str = "snooze-60";
pub const ACTION_EVENT: &str = "reminders://action";

/// What the user did with a notification: `tap` (opened it), `snooze-10` or `snooze-60`, and the
/// to-do it was about (none for a summary).
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReminderAction {
  action: String,
  task_id: Option<String>,
  object_id: Option<String>,
}

fn extra_str(performed: &ActionPerformed, key: &str) -> Option<String> {
  performed.notification()?.extra().get(key).and_then(Value::as_str).map(str::to_owned)
}

/// The event for an action, or none for one Annoto did not offer (a dismissal on some systems).
fn action_of(performed: &ActionPerformed) -> Option<ReminderAction> {
  let action = performed.action_id();
  if ![SNOOZE_SHORT, SNOOZE_LONG, "tap"].contains(&action) {
    return None;
  }
  Some(ReminderAction {
    action: action.to_owned(),
    task_id: extra_str(performed, "taskId"),
    object_id: extra_str(performed, "objectId"),
  })
}

/// The Snooze buttons, and the handler that brings Annoto forward on a click and hands the action
/// to the window. Before the first notification: one shown earlier reports nothing.
pub fn setup<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
  let notification = app.notification();
  let snooze = vec![
    Action::builder(SNOOZE_SHORT, "Snooze 10 min").build(),
    Action::builder(SNOOZE_LONG, "Snooze 1 hour").build(),
  ];
  let _ = notification.register_action_types(vec![ActionType::builder(REMINDER_ACTIONS).actions(snooze).build()]);
  let handle = app.clone();
  let _ = notification.on_action(move |performed| {
    let Some(action) = action_of(performed) else { return };
    if action.action == "tap" {
      crate::show_main(&handle);
    }
    if let Err(e) = handle.emit_to("main", ACTION_EVENT, action) {
      log::warn!("reminder action not delivered: {e}");
    }
  });
  Ok(())
}

/// Shows one notification. `task_id`/`object_id` name the to-do (its click opens it, and it offers
/// Snooze); without them it is a summary, whose click opens Tasks.
#[tauri::command]
pub fn reminders_notify(
  app: AppHandle,
  id: i32,
  title: String,
  body: String,
  task_id: Option<String>,
  object_id: Option<String>,
) -> Result<(), String> {
  let mut builder = app.notification().builder().id(id).title(title).body(body);
  if let (Some(task), Some(object)) = (task_id, object_id) {
    builder = builder.action_type_id(REMINDER_ACTIONS).extra("taskId", task).extra("objectId", object);
  }
  builder.show().map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
  use super::*;
  use serde_json::json;

  fn performed(action: &str, extra: Value) -> ActionPerformed {
    serde_json::from_value(json!({ "actionId": action, "notification": { "id": 1, "extra": extra } })).unwrap()
  }

  #[test]
  fn a_click_or_a_snooze_names_the_to_do() {
    let todo = json!({ "taskId": "t1", "objectId": "o1" });
    let expect = |action: &str| ReminderAction { action: action.into(), task_id: Some("t1".into()), object_id: Some("o1".into()) };
    assert_eq!(action_of(&performed("tap", todo.clone())), Some(expect("tap")));
    assert_eq!(action_of(&performed("snooze-60", todo)), Some(expect("snooze-60")));
  }

  #[test]
  fn a_summary_click_names_no_to_do_and_other_actions_are_ignored() {
    let summary = action_of(&performed("tap", json!({}))).unwrap();
    assert_eq!((summary.task_id, summary.object_id), (None, None));
    assert_eq!(action_of(&performed("dismiss", json!({}))), None);
  }
}
