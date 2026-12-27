import { SERVER_INFO } from '../mcp/protocol';
import { compareVersions } from './changelog';

/** The version this window runs, known without asking (one of the places RELEASING.md keeps in step). */
export const APP_VERSION = SERVER_INFO.version;

/** The last version whose What's new this computer has seen. */
export const SEEN_KEY = 'annoto.update.seen';
/** The version the app is about to restart into. */
export const COMING_KEY = 'annoto.update.coming';

type NewsStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** What a start has to tell: everything after `from` (null: this version alone). */
export interface News {
  from: string | null;
  /** The update moment brought us here: the window opens on its colour (components/updates). */
  arriving: boolean;
}

export function browserNewsStorage(): NewsStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** The news of this start, or null when this version has been seen, or there was no Annoto here before (`fresh`). */
export function newsAtStart(storage: NewsStorage | null, { current = APP_VERSION, fresh }: { current?: string; fresh: boolean }): News | null {
  if (!storage || fresh) return null;
  const from = storage.getItem(SEEN_KEY);
  if (from !== null && compareVersions(from, current) >= 0) return null;
  return { from, arriving: storage.getItem(COMING_KEY) === current };
}

/** ponytail: a full or blocked storage only means What's new may show once more. */
function remember(write: () => void): void {
  try {
    write();
  } catch (e) {
    console.warn('Could not remember the update:', e);
  }
}

export function markComing(storage: NewsStorage | null, version: string): void {
  remember(() => storage?.setItem(COMING_KEY, version));
}

export function markSeen(storage: NewsStorage | null, current = APP_VERSION): void {
  remember(() => {
    storage?.setItem(SEEN_KEY, current);
    storage?.removeItem(COMING_KEY);
  });
}
