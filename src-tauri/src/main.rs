// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
  // The meeting recorder is this program started again with `--listen` (src/listen/recorder.rs).
  let args: Vec<String> = std::env::args().skip(1).collect();
  if args.first().is_some_and(|a| a == "--listen") {
    std::process::exit(app_lib::listen_main(&args[1..]));
  }
  app_lib::run();
}
