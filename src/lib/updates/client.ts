import { invoke } from '@tauri-apps/api/core';

/** The Rust side of updates (src-tauri/src/updates.rs); a fake in tests. Errors arrive as readable strings. */
export interface UpdateClient {
  /** The newer version on offer, or null when this one is the latest. */
  check(): Promise<string | null>;
  /** Downloads, installs and restarts into the newer version. */
  install(): Promise<void>;
}

export const tauriUpdateClient: UpdateClient = {
  check: () => invoke('update_check'),
  install: () => invoke('update_install'),
};
