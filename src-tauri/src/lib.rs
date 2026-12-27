#[cfg(desktop)]
mod ai_accounts;
#[cfg(desktop)]
mod ai_settings;
#[cfg(desktop)]
mod ai_tools;
#[cfg(desktop)]
mod anywhere;
#[cfg(desktop)]
mod calendars;
#[cfg(desktop)]
mod export;
#[cfg(desktop)]
mod import;
mod listen;
#[cfg(desktop)]
mod fn_key;
#[cfg(desktop)]
mod launcher;
#[cfg(desktop)]
mod mcp;
#[cfg(desktop)]
mod refresh;
#[cfg(desktop)]
mod reminders;
#[cfg(desktop)]
mod sync;
#[cfg(desktop)]
mod updates;

/// Bring the main window back (Dock click, tray "Open Annoto").
#[cfg(desktop)]
fn show_main<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
  use tauri::Manager;
  if let Some(w) = app.get_webview_window("main") {
    let _ = w.unminimize();
    let _ = w.show();
    let _ = w.set_focus();
  }
}

/// Windows/Linux have no Dock to bring a hidden window back: a tray icon does it.
#[cfg(all(desktop, not(target_os = "macos")))]
fn setup_tray(app: &tauri::AppHandle) -> tauri::Result<()> {
  use tauri::menu::{Menu, MenuItem};
  use tauri::tray::TrayIconBuilder;
  let open = MenuItem::with_id(app, "open", "Open Annoto", true, None::<&str>)?;
  let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
  let menu = Menu::with_items(app, &[&open, &quit])?;
  let mut tray = TrayIconBuilder::new().tooltip("Annoto").menu(&menu).on_menu_event(|app, event| match event.id.as_ref() {
    "open" => show_main(app),
    "quit" => app.exit(0),
    _ => {}
  });
  if let Some(icon) = app.default_window_icon() {
    tray = tray.icon(icon.clone());
  }
  tray.build(app)?;
  Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  let builder = tauri::Builder::default();
  // First plugin, per its docs: a second launch (Start menu, .desktop, Dock while hidden)
  // shows the running window instead of starting another Annoto on the same database,
  // MCP port and refresh schedule.
  #[cfg(desktop)]
  let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_main(app)));
  let builder = builder
    .plugin(tauri_plugin_sql::Builder::default().build())
    .plugin(tauri_plugin_opener::init());
  #[cfg(target_os = "macos")]
  let builder = builder.plugin(tauri_nspanel::init());
  #[cfg(desktop)]
  let builder = builder
    .plugin(launcher::plugin())
    .plugin(tauri_plugin_updater::Builder::new().build())
    .plugin(tauri_plugin_notification::init())
    // Managed before any window exists: a command may run as soon as the page loads.
    .manage(export::ExportRoot::default())
    .manage(import::ImportRoot::default())
    .manage(updates::ReadyUpdate::default())
    .invoke_handler(tauri::generate_handler![
    launcher::launcher_show,
    launcher::launcher_set_shortcut,
    launcher::launcher_suspend_shortcut,
    launcher::launcher_fit,
    launcher::launcher_hide,
    launcher::launcher_toggle,
    launcher::launcher_screenshot,
    launcher::launcher_clipboard_image,
    mcp::mcp_reply,
    mcp::mcp_ready,
    ai_settings::ai_settings_get,
    ai_settings::ai_settings_set,
    ai_settings::ai_regenerate_tokens,
    refresh::ai_refresh_now,
    refresh::ai_refresh_status,
    ai_tools::ai_accounts,
    ai_tools::ai_provider,
    ai_tools::ai_account_add,
    ai_tools::ai_account_cancel,
    ai_tools::ai_account_command,
    ai_tools::ai_account_look,
    ai_tools::ai_account_sign_in,
    ai_tools::ai_account_connector,
    ai_tools::ai_account_role,
    ai_tools::ai_account_remove,
    calendars::calendars_list,
    calendars::calendar_probe,
    calendars::calendar_add,
    calendars::calendar_update,
    calendars::calendar_remove,
    calendars::calendar_fetch,
    sync::sync_config_get,
    sync::sync_connect,
    sync::sync_config_clear,
    sync::sync_request,
    sync::sync_backups_delete,
    listen::listen_check,
    listen::listen_start,
    listen::listen_check_audio,
    listen::listen_stop,
    listen::listen_status,
    listen::listen_audio,
    listen::listen_model_retry,
    listen::listen_reset_mic,
    listen::listen_summary_part,
    listen::listen_summary_whole,
    updates::update_check,
    updates::update_download,
    updates::update_restart,
    listen::dictation_start,
    listen::dictation_stop,
    listen::dictation_cancel,
    listen::dictation_tidy,
    listen::dictation_edit,
    listen::notes_ask,
    listen::notes_promises,
    listen::meaning::meaning_model,
    listen::meaning::meaning_download,
    listen::meaning::meaning_stop,
    listen::meaning::meaning_remove,
    listen::meaning::meaning_embed,
    listen::meaning::meaning_search,
    listen::meaning::meaning_alike,
    anywhere::dictation_anywhere,
    anywhere::dictation_anywhere_suspend,
    anywhere::dictation_hud,
    anywhere::dictation_hud_fit,
    anywhere::dictation_paste,
    anywhere::dictation_can_type,
    export::export_choose_file,
    export::export_choose_folder,
    export::export_write,
    export::export_reveal,
    import::import_choose_folder,
    import::import_choose_file,
    import::import_read_texts,
    import::import_read_file,
    reminders::reminders_notify
  ]);
  builder
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      // Every state before any window. The main window already exists and is loading (Tauri builds
      // the config's windows before this hook), and on Windows building a webview pumps the message
      // loop, so the page's first commands can run in the middle of launcher::setup. They must find
      // their state managed, or the app fails to start with "state not managed".
      #[cfg(desktop)]
      fn_key::setup(app.handle());
      #[cfg(desktop)]
      {
        use tauri::Manager;
        let dir = app.path().app_config_dir()?;
        app.manage(calendars::CalendarsState::new(dir.clone()));
        app.manage(sync::SyncState::new(dir.clone()));
        listen::setup(app.handle());
        let settings = ai_settings::load_or_create(&dir);
        app.manage(ai_settings::AiState::new(dir, settings));
        app.manage(mcp::McpBridge::default());
        app.manage(refresh::RefreshState::default());
        app.manage(ai_tools::SignIn::default());
        mcp::start(app.handle());
        refresh::start(app.handle());
      }
      #[cfg(desktop)]
      launcher::setup(app.handle())?;
      #[cfg(desktop)]
      anywhere::setup(app.handle())?;
      #[cfg(desktop)]
      reminders::setup(app.handle())?;
      #[cfg(all(desktop, not(target_os = "macos")))]
      setup_tray(app.handle())?;
      Ok(())
    })
    // Closing the main window hides it: the MCP endpoint and the reading of accounts keep
    // running (spec 2026-10-18 §6.9). Quit from the app menu / ⌘Q or the tray.
    .on_window_event(|window, event| {
      if window.label() == "main" {
        if let tauri::WindowEvent::CloseRequested { api, .. } = event {
          api.prevent_close();
          let _ = window.hide();
        }
      }
    })
    .build(tauri::generate_context!())
    .expect("error while building tauri application")
    .run(|app, event| {
      #[cfg(target_os = "macos")]
      if let tauri::RunEvent::Reopen { .. } = event {
        show_main(app);
      }
      if let tauri::RunEvent::Exit = event {
        listen::summary::stop_all();
        tauri::Manager::state::<refresh::RefreshState>(app).close();
      }
    });
}

/// The meeting recorder: Annoto started again with `--listen` (src/listen/recorder.rs).
pub fn listen_main(args: &[String]) -> i32 {
  listen::recorder::main(args)
}
