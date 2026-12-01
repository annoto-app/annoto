// The Mac's sync (plan 3): its own SQLite file, the server reached through Rust (tauriTransport.ts), the keys in the
// webview's IndexedDB as on the web. Unlike the web, a Mac start never wipes anything: its database is the person's
// notes, not a copy.
import { invoke } from '@tauri-apps/api/core';
import type { SqlClient } from '../db/SqlClient';
import { createIndexedDbKeyStore, type KeyStore } from './keyStore';
import { getMeta } from './rows';
import { KeysNotClearedError } from './lock';
import { warnInConsole, type SyncScheduler } from './scheduler';
import { createTauriTransport } from './tauriTransport';
import type { RawAnswer, SyncTransport } from './transport';
import { JOINED_KEY, VAULT_KEY, visibilityEnv, type RunningSync, type SyncEnv, type SyncVault } from './webBoot';


export interface DesktopSyncDeps {
  /** The raw database (never the app's write-hooked one). */
  db: SqlClient;
  keyStore: KeyStore;
  transport: SyncTransport;
  /** Rust holds a server address and login (sync.json). */
  configured(): Promise<boolean>;
}

/** The Mac's sync for Settings › Sync: what runs (null until a vault is set up here), and what setting one up needs. */
export interface DesktopSync {
  running: RunningSync | null;
  deps: DesktopSyncDeps;
  /** Starts sync on the vault Settings › Sync just set up, in place; false when there is none to open. */
  start(): Promise<boolean>;
  /** Disconnect stopped sync: the app runs on without it. */
  stopped(): void;
}

/** What Rust shows of sync.json: the address only. */
export interface SyncConfigView {
  url: string;
}

/** The server login Rust keeps in sync.json (src-tauri/src/sync.rs). */
export interface SyncConfigBridge {
  get(): Promise<SyncConfigView | null>;
  /** Probes GET /api/rev with this address and password; Rust keeps them only when the server says 200. Rejects
   *  with Rust's text: `network: …` / `timeout: …` when unreachable, a person-facing reason for a bad address. */
  connect(url: string, password: string): Promise<RawAnswer>;
  clear(): Promise<void>;
}

export const syncConfig: SyncConfigBridge = {
  get: () => invoke<SyncConfigView | null>('sync_config_get'),
  connect: (url, password) => invoke<RawAnswer>('sync_connect', { url, password }),
  clear: () => invoke<void>('sync_config_clear'),
};

/** Deletes the copies of the notes taken before sync started (Rust looks for them by name); how many went. */
export const deleteSyncBackups = (): Promise<number> => invoke<number>('sync_backups_delete');

export function desktopSyncDeps(db: SqlClient): DesktopSyncDeps {
  return {
    db,
    keyStore: createIndexedDbKeyStore(),
    transport: createTauriTransport(),
    configured: async () => (await syncConfig.get()) !== null,
  };
}

/** The Mac pulls attachment bodies, and keeps listening for changes with its window hidden: it is the hub that has
 *  every note, and an idle long poll costs next to nothing. */
export function desktopSyncEnv(): SyncEnv {
  return { ...visibilityEnv(), isVisible: () => true, blobs: true };
}

/** The vault the Mac syncs with at start: Rust holds a server login, the key store holds keys, and this database
 *  finished joining or creating the vault those keys open. Otherwise null, and Settings › Sync offers the way on. */
export async function desktopSyncVault(deps: DesktopSyncDeps, warn = warnInConsole): Promise<SyncVault | null> {
  const { db, keyStore, transport } = deps;
  if (!(await deps.configured())) return null;
  const stored = await keyStore.load().catch((e: unknown) => {
    warn('reading the vault keys failed; sync stays off until the passphrase is entered again', e);
    return null;
  });
  if (!stored) return null;
  const joined = (await getMeta(db, JOINED_KEY)) === '1' && (await getMeta(db, VAULT_KEY)) === stored.vaultId;
  return joined ? { db, transport, keyStore, stored } : null;
}

/** Disconnect this Mac, in this order: no cycle runs or starts, the keys go, then the server login, then the app
 *  runs on without sync (no restart). The notes and the sync bookkeeping stay, so reconnecting to the same vault
 *  resumes. A key store that cannot be cleared stops here with KeysNotClearedError and sync starts again: nothing
 *  changed. */
export async function disconnectMac(
  running: { scheduler: Pick<SyncScheduler, 'stop' | 'start'> },
  keyStore: Pick<KeyStore, 'clear'>,
  config: Pick<SyncConfigBridge, 'clear'>,
  stopped: () => void,
  warn = warnInConsole,
): Promise<void> {
  await running.scheduler.stop();
  try {
    await keyStore.clear();
  } catch (e) {
    running.scheduler.start();
    throw new KeysNotClearedError(e);
  }
  // Past the keys: a login left behind starts nothing without them, so sync ends either way.
  await config.clear().catch((e: unknown) => warn('clearing the server login failed; Settings › Sync offers it again', e));
  stopped();
}

/** The Mac's sync as Settings › Sync and the sidebar read it: a new snapshot each time sync starts or stops. */
export interface LiveDesktopSync {
  get(): DesktopSync;
  subscribe(listener: () => void): () => void;
}

/** Starts sync for a vault (wiring the app's write hook to it), or lets it go for null. */
export type LaunchSync = (vault: SyncVault | null) => RunningSync | null;

export function liveDesktopSync(deps: DesktopSyncDeps, launch: LaunchSync, initial: RunningSync | null): LiveDesktopSync {
  const listeners = new Set<() => void>();
  let snapshot: DesktopSync;
  const set = (running: RunningSync | null) => {
    snapshot = { running, deps, start, stopped };
    for (const l of listeners) l();
  };
  async function start(): Promise<boolean> {
    if (snapshot.running) return true;
    const vault = await desktopSyncVault(deps);
    if (!vault) return false;
    set(launch(vault));
    return true;
  }
  const stopped = () => set(launch(null));
  snapshot = { running: initial, deps, start, stopped };
  return {
    get: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
