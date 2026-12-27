import { Channel, invoke } from '@tauri-apps/api/core';

/** Bytes so far, and all of them when the server says how many. */
export interface DownloadProgress {
  done: number;
  total: number | null;
}

/** The Rust side of updates (src-tauri/src/updates.rs); a fake in tests. Errors arrive as readable strings. */
export interface UpdateClient {
  /** The newer version on offer, or null when this one is the latest. */
  check(): Promise<string | null>;
  /** Downloads the newer version and checks its signature; done at once when it is there already. */
  download(onProgress: (p: DownloadProgress) => void): Promise<void>;
  /** Installs what was downloaded and restarts into it: it returns only when it could not. */
  restart(): Promise<void>;
}

export const tauriUpdateClient: UpdateClient = {
  check: () => invoke('update_check'),
  download: (onProgress) => invoke('update_download', { onProgress: new Channel<DownloadProgress>(onProgress) }),
  restart: () => invoke('update_restart'),
};
