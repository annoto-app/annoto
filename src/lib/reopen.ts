// A restart that opens on Settings › Sync, not Home: after a Mac joins a vault, the section shows it in sync.
import type { ViewTarget } from './nav/target';

const KEY = 'annoto.reopen';
const SYNC: ViewTarget = { kind: 'settings', section: 'sync' };

export function restartOnSync(reload: () => void = () => location.reload()): void {
  // ponytail: storage refused (private mode) only means the restart opens on Home.
  try {
    sessionStorage.setItem(KEY, 'sync');
  } catch {
    /* opens on Home */
  }
  reload();
}

/** Where the app opens after restartOnSync, once; undefined for a usual start. */
export function reopenAfterRestart(): ViewTarget | undefined {
  try {
    if (sessionStorage.getItem(KEY) !== 'sync') return undefined;
    sessionStorage.removeItem(KEY);
    return SYNC;
  } catch {
    return undefined;
  }
}
