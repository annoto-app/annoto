// The web build's start (spec §13): a local database in a worker, the unlock screen when this browser holds no keys,
// then the app as on the desktop, with sync in the background.
import { createRepos } from '../db/index';
import { runMigrations } from '../db/migrations';
import { checkDataFormat } from '../db/dataFormat';
import type { SqlClient } from '../db/SqlClient';
import {
  DatabaseBusyError,
  DatabaseTimeoutError,
  openWasmDatabase,
  StorageUnavailableError,
  type WasmDatabase,
} from '../db/wasm/wasmClient';
import type { WorkspaceStore, WorkspaceStoreOptions } from '../../stores/useWorkspaceStore';
import type { FeedStore } from '../../stores/useFeedStore';
import type { AppliedChange } from './apply';
import type { KdfParams } from './crypto';
import { rebuildAllDerived, rebuildDerived } from './derived';
import { createSyncEngine, SchemaMismatchError, type SyncEngine } from './engine';
import { createIndexedDbKeyStore, type KeyStore, type StoredVault } from './keyStore';
import { createAttachmentFetcher } from './lazy';
import { leaveServer } from './leaveServer';
import type { SyncController } from './lock';
import { countPending } from './pending';
import { reloadAfterSync } from './reload';
import { LAST_PULLED_REV, getMeta, setMeta } from './rows';
import { createSyncScheduler, UPDATE_REQUIRED, warnInConsole, type SyncScheduler } from './scheduler';
import { createFetchTransport, isNetworkError, type SyncTransport } from './transport';
import { createVaultActions, type UnlockActions } from './vaultActions';
import { changeVaultPassphrase } from './vault';

/** sync_meta: '1' once this database finished its first pull and its full migrations (or created the vault). */
export const JOINED_KEY = 'joined';
/** sync_meta: the id of the vault this database joined or created. The Mac reconnects only to that vault. */
export const VAULT_KEY = 'vault';

/** sync_meta: '1' from the moment a Lock starts clearing this browser's keys. A start without keys wipes the database
 *  only behind it (M2): keys lost any other way leave the notes, and the passphrase opens them again. */
export const LOCKING_KEY = 'locking';

export async function markLocking(db: SqlClient): Promise<void> {
  await setMeta(db, LOCKING_KEY, '1');
}

/** This database finished joining or creating the vault `vaultId`. */
export async function markJoined(db: SqlClient, vaultId: string): Promise<void> {
  await setMeta(db, VAULT_KEY, vaultId);
  await setMeta(db, JOINED_KEY, '1');
}

export interface WebBootDeps {
  openDatabase(): Promise<WasmDatabase>;
  keyStore: KeyStore;
  transport: SyncTransport;
  /** navigator.storage.persist(): asks the browser not to evict the database. */
  persist(): Promise<unknown>;
  kdf?: KdfParams;
  /** During a join's first pull, after each page: how many notes this browser holds so far (the opening screen). */
  onJoinProgress?(notes: number): void;
}

/** A database unlocked for a vault: the raw database (never the app's write-hooked one), the server, the keys. */
export interface SyncVault {
  db: SqlClient;
  transport: SyncTransport;
  keyStore: KeyStore;
  stored: StoredVault;
}

/** An unlocked browser: its database, ready for the app, and the vault it syncs with. */
export interface WebVault extends SyncVault {
  db: WasmDatabase;
}

export type WebStart =
  | { kind: 'ready'; vault: WebVault }
  | {
      kind: 'unlock';
      /** For the unlock screen. */
      actions: UnlockActions;
      /** After the screen's onJoined / onCreated: the first pull and migrations, then the app can start. */
      finish(stored: StoredVault, how: 'joined' | 'created'): Promise<WebVault>;
    };

/** The browser's own pieces. The origin, not a relative URL: a page opened as https://me:pw@host/ would hand fetch
 *  its credentials, which it refuses. No Authorization header: the browser's Basic-auth login rides along. */
export function browserBootDeps(): WebBootDeps {
  return {
    openDatabase: () => openWasmDatabase(),
    keyStore: createIndexedDbKeyStore(),
    transport: createFetchTransport(location.origin),
    persist: async () => navigator.storage?.persist?.(),
  };
}

const hasTable = async (db: SqlClient, name?: string): Promise<boolean> =>
  (
    await db.select<{ n: number }>(
      `SELECT count(*) AS n FROM sqlite_master WHERE type = 'table'${name ? ' AND name = ?' : ''}`,
      name ? [name] : [],
    )
  )[0].n > 0;

const isJoined = async (db: SqlClient): Promise<boolean> =>
  (await hasTable(db, 'sync_meta')) && (await getMeta(db, JOINED_KEY)) === '1';

/** The engine on the raw database. `blobs`: false on the web, which fetches an attachment body when opened (P2-R1);
 *  true on the Mac. After rows apply, their derived data is rebuilt through repos on the same raw database, then
 *  `applied` is told. */
function engineFor(
  vault: SyncVault,
  applied?: (changes: AppliedChange[]) => void | Promise<void>,
  { blobs = false, pullLimit }: { blobs?: boolean; pullLimit?: number } = {},
): SyncEngine {
  const derived = createRepos(vault.db);
  return createSyncEngine({
    db: vault.db,
    transport: vault.transport,
    keys: vault.stored.keys,
    deviceId: vault.stored.deviceId,
    blobs,
    pullLimit,
    onApplied: async (changes) => {
      await rebuildDerived(derived, changes, vault.db);
      await applied?.(changes);
    },
  });
}

/** Join (spec §13): the schema only, so the pulled rows meet no local seeds; the whole first pull (each page applied
 *  as it comes, so a cut pull resumes); then the full migrations, whose seeds find the builtins pulled; then the
 *  derived data of every object, rebuilt once (I2); then the mark. Run again from the top when a start finds keys
 *  without the mark. */
export async function joinVault(vault: SyncVault, onProgress?: (notes: number) => void, blobs = false): Promise<void> {
  await runMigrations(vault.db, { schemaOnly: true });
  const notes = async () => (await vault.db.select<{ n: number }>('SELECT count(*) AS n FROM objects'))[0].n;
  // A join resumed at boot starts from what an earlier start received.
  const already = onProgress ? await notes() : 0;
  if (already > 0) onProgress?.(already);
  await engineFor(vault, onProgress && (async () => onProgress(await notes())), { blobs }).pull();
  await runMigrations(vault.db);
  await rebuildAllDerived(createRepos(vault.db), vault.db);
  await markJoined(vault.db, vault.stored.vaultId);
}

/** Steps 1–3 of the web boot: the database, persistent storage, then the keys or the unlock screen. */
export async function startWeb(deps: WebBootDeps = browserBootDeps()): Promise<WebStart> {
  const { keyStore, transport } = deps;
  let db = await deps.openDatabase();
  // A database a newer Annoto wrote in this browser stops the start before anything here writes, wipes or unlocks it.
  await checkDataFormat(db);
  // Not awaited: a browser may ask the person, and the answer must not hold up the start.
  deps.persist().catch(() => {});

  let stored = await keyStore.load();
  // A join not finished whose server now holds another vault (removed and created again): the database holds only
  // part of the old vault's first pull, as the app never opened, so it starts over at the unlock screen.
  if (stored && !(await isJoined(db)) && (await transport.rev()).vaultId !== stored.vaultId) {
    await keyStore.clear();
    stored = null;
  }
  if (stored) {
    const vault: WebVault = { db, transport, keyStore, stored };
    // A Lock that could not clear the keys started sync again: its mark must not wipe a later start.
    if (await hasTable(db, 'sync_meta')) await db.execute('DELETE FROM sync_meta WHERE key = ?', [LOCKING_KEY]);
    if (await isJoined(db)) await runMigrations(db);
    else await joinVault(vault, deps.onJoinProgress);
    return { kind: 'ready', vault };
  }

  // Join and create start from an empty database, except one that joined a vault and lost its keys some other way than
  // a Lock (M2): it may hold the only copy of edits, so it waits for its vault's passphrase. Otherwise tables with no
  // keys are what an interrupted Lock left (it marks, then clears the keys), or the seeds of a create that met
  // another vault.
  const emptyDatabase = async () => {
    if (!(await hasTable(db))) return;
    await db.wipe();
    db = await deps.openDatabase();
  };
  const metaOf = async (key: string) => ((await hasTable(db, 'sync_meta')) ? getMeta(db, key) : null);
  const kept = (await isJoined(db)) && (await metaOf(LOCKING_KEY)) !== '1';
  if (!kept) await emptyDatabase();
  // Built at each call: the database may have been replaced since.
  const actionsNow = () => createVaultActions({ db, transport, keyStore, kdf: deps.kdf });
  return {
    kind: 'unlock',
    actions: {
      ...actionsNow(),
      // Join after a create that found the server already had a vault (P2-R19): the seeds the commit's migrations
      // wrote would meet the pulled rows, so the database is emptied first (P2-R20), and before join saves the keys:
      // a tab closed after the save must never leave keys beside the seeds. It holds only those seeds, never notes.
      async join(passphrase) {
        // A database kept for its vault stays when this is that vault; anything else starts empty.
        const server = await transport.getVault();
        if (!server || server.vaultId !== (await metaOf(VAULT_KEY))) await emptyDatabase();
        return actionsNow().join(passphrase);
      },
      // Create: the full migrations first, so the commit marks every seeded row for the first push.
      async commit(pending) {
        await runMigrations(db);
        return actionsNow().commit(pending);
      },
    },
    async finish(next, how) {
      const vault: WebVault = { db, transport, keyStore, stored: next };
      // The commit already reset the sync state and marked everything dirty; the scheduler's first cycle pushes it.
      if (how === 'created') await markJoined(db, next.vaultId);
      else if (!(await isJoined(db))) await joinVault(vault, deps.onJoinProgress);
      return vault;
    },
  };
}

/** The workspace store's web options: an attachment body is fetched when first opened (P2-R1). */
export function webStoreOptions(vault: WebVault): WorkspaceStoreOptions {
  return {
    fetchMissingAttachment: createAttachmentFetcher({ db: vault.db, transport: vault.transport, keys: vault.stored.keys }),
    deviceId: () => vault.stored.deviceId,
  };
}

export interface SyncEnv {
  isVisible(): boolean;
  onVisible(cb: () => void): () => void;
  /** Reports a failure that is not the cycle's own (a store reload, an unexpected poll error). */
  warn?(message: string, error: unknown): void;
  /** Entries per pull page; tests use small pages. */
  pullLimit?: number;
  /** Pull attachment bodies with their rows (the Mac). */
  blobs?: boolean;
  /** The revision poll's interval (scheduler default: 5 s). */
  pollMs?: number;
}

export interface WebSyncEnv extends Omit<SyncEnv, 'blobs' | 'pollMs'> {
  reload(): void;
}

/** Sync running in the background, on either build. */
export interface RunningSync {
  scheduler: SyncScheduler;
  pending(): Promise<number>;
  /** vault.ts changeVaultPassphrase on this vault's server. */
  changePassphrase(current: string, next: string): Promise<void>;
  /** This device's id in the vault (sync_conflicts.device names the device a kept version came from). */
  deviceId: string;
}

/** Page visibility, the same in a browser and in the Mac's webview. The network going or coming back counts as shown
 *  again: a cycle finds out at once, not after a held poll's time limit or a back-off of up to 10 min. */
export function visibilityEnv(): Pick<SyncEnv, 'isVisible' | 'onVisible'> {
  const shown = () => document.visibilityState === 'visible';
  return {
    isVisible: shown,
    onVisible(cb) {
      const onChange = () => {
        if (shown()) cb();
      };
      document.addEventListener('visibilitychange', onChange);
      window.addEventListener('online', onChange);
      window.addEventListener('offline', onChange);
      return () => {
        document.removeEventListener('visibilitychange', onChange);
        window.removeEventListener('online', onChange);
        window.removeEventListener('offline', onChange);
      };
    },
  };
}

/** Sync in the background. After each page a pull applies, derived data is rebuilt; the store slices reload once, at
 *  the end of the cycle (P2-R21). */
export function startSync(vault: SyncVault, stores: { workspace: WorkspaceStore; feed: FeedStore }, env: SyncEnv): RunningSync {
  const warn = env.warn ?? warnInConsole;
  let applied = false;
  let changedDocIds = new Set<string>();
  const engine = engineFor(
    vault,
    (changes) => {
      applied = true;
      for (const c of changes) if (c.tbl === 'object_docs' && typeof c.pk[0] === 'string') changedDocIds.add(c.pk[0]);
    },
    { blobs: env.blobs, pullLimit: env.pullLimit },
  );
  /** One cycle, then one reload when it applied rows, also when it failed after some pages. A failed reload is not
   *  the cycle's failure: the cursor already moved past those rows, so failing the cycle would retry nothing. A
   *  stopped cycle (a Lock) skips the reload; the next cycle after a restart does it. */
  async function cycle(signal: AbortSignal): Promise<unknown> {
    try {
      return await engine.cycle({ signal });
    } finally {
      if (applied && !signal.aborted) {
        const reload = { changedDocIds: [...changedDocIds] };
        applied = false;
        changedDocIds = new Set();
        await reloadAfterSync(stores.workspace, stores.feed, reload).catch((e: unknown) => warn('reloading the notes after a sync failed', e));
      }
    }
  }
  const scheduler = createSyncScheduler({
    cycle,
    rev: () => vault.transport.rev(),
    pulledRev: async () => Number((await getMeta(vault.db, LAST_PULLED_REV)) ?? 0),
    vaultId: vault.stored.vaultId,
    pending: () => countPending(vault.db),
    isVisible: env.isVisible,
    onVisible: env.onVisible,
    warn,
    pollMs: env.pollMs,
    watch: (after, signal) => vault.transport.watch(after, signal),
  });
  scheduler.start();
  return {
    scheduler,
    pending: () => countPending(vault.db),
    changePassphrase: (current, next) => changeVaultPassphrase(vault.transport, current, next),
    deviceId: vault.stored.deviceId,
  };
}

/** Step 5 on the web: no blob bodies, the 5 s poll, and Lock this browser. */
export function startWebSync(
  vault: WebVault,
  stores: { workspace: WorkspaceStore; feed: FeedStore },
  env: WebSyncEnv = { ...visibilityEnv(), reload: () => void leaveServer().then(() => location.reload()) },
): SyncController {
  return {
    ...startSync(vault, stores, env),
    keyStore: vault.keyStore,
    db: vault.db,
    markLocking: () => markLocking(vault.db),
    reload: env.reload,
  };
}

/** A full-screen boot error. `retry`: the label of a button that loads the page again, when that can help. */
export interface BootFailure {
  title: string;
  detail: string | null;
  retry: string | null;
}

/** What the full-screen boot error says for a database that cannot open, a vault from a newer version (met by the
 *  first pull), or a first pull the network cut (at unlock, or a join resumed at boot: the next start goes on from
 *  the last page, I6); null for any other failure. */
export function bootFailure(e: unknown): BootFailure | null {
  if (isNetworkError(e)) {
    return { title: "Couldn't reach your server", detail: "What arrived is kept; try again when you're online.", retry: 'Try again' };
  }
  if (e instanceof SchemaMismatchError) return { ...UPDATE_REQUIRED, retry: null };
  if (e instanceof DatabaseBusyError) return { title: 'Annoto is already open in another tab', detail: null, retry: null };
  if (e instanceof DatabaseTimeoutError) return { title: "Annoto's database did not start", detail: e.message, retry: 'Reload' };
  if (e instanceof StorageUnavailableError) {
    return { title: "Annoto needs browser storage it can't use here (private browsing?)", detail: e.message, retry: null };
  }
  return null;
}
