// Lock this browser (spec §12, web): the vault keys and the local database leave the browser; the notes stay in
// the vault, and the passphrase opens them again.
import type { KeyStore } from './keyStore';
import type { SyncScheduler } from './scheduler';
import type { RunningSync } from './webBoot';

/** What Settings › Sync needs on the web. */
export interface SyncController extends RunningSync {
  scheduler: SyncScheduler;
  /** Counts the local changes not in the vault yet, now (the Lock dialog, M1). */
  pending(): Promise<number>;
  keyStore: Pick<KeyStore, 'clear'>;
  db: { wipe(): Promise<void> };
  /** Marks the database as being locked, before the keys go (webBoot.ts LOCKING_KEY, M2). */
  markLocking(): Promise<void>;
  /** Starts the page over (the unlock screen). */
  reload(): void;
}

/** The key store could not be cleared: nothing left the browser, and sync was started again. */
export class KeysNotClearedError extends Error {
  name = 'KeysNotClearedError';
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
  }
}

/**
 * In this order: no cycle runs or starts (stop waits for one in flight), the keys go, the database goes, the page
 * starts over. The cleared keys are the point of no return: a wipe that fails still reloads, and a start with no
 * keys removes a database left behind (webBoot.ts). A key store that cannot be cleared stops here with
 * KeysNotClearedError, the database untouched and sync started again: nothing changed, so this browser goes on
 * syncing.
 */
export async function lockBrowser(c: SyncController): Promise<void> {
  await c.scheduler.stop();
  try {
    await c.markLocking();
    await c.keyStore.clear();
  } catch (e) {
    c.scheduler.start();
    throw new KeysNotClearedError(e);
  }
  try {
    await c.db.wipe();
  } finally {
    c.reload();
  }
}
