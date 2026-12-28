// When the web runs a sync cycle (spec §11, §13): at start, when the page is shown, 1 s after local writes settle,
// and when a long poll of /api/rev (only while shown; the Mac always) sees the server move: held up to 20 s by the
// server, then asked again at once; a server that answers at once is polled every 5 s instead. One cycle at a time;
// a trigger during a cycle becomes one follow-up. Failures back off 30 s, doubling, up to 10 min; a vault from a newer version stops
// sync until this device is updated, and so does a server that holds another vault than this browser's, or none
// (P2-R24): each cycle and each poll checks the vault's id first. A server behind what this device already pulled stops
// it too: each cycle checks the revision, and a poll that sees it move starts a cycle.
import { SchemaMismatchError } from './incoming';
import type { RevInfo } from './protocol';
import { isNetworkError } from './transport';

export const WRITE_SETTLE_MS = 1000;
/** A long poll that came back sooner than this with nothing new was not held: a server without long polls. */
export const LONG_POLL_HELD_MS = 1000;
export const REV_POLL_MS = 5000;
export const BACKOFF_FIRST_MS = 30_000;
export const BACKOFF_MAX_MS = 600_000;

/** What the person reads when the vault holds data from a newer version (Settings › Sync, the boot screen). */
export const UPDATE_REQUIRED = { title: 'Update Annoto on this device', detail: 'The vault holds notes from a newer version.' };
/** The server's vault was replaced (its file removed and a vault created again): this browser's keys open the old
 *  one. Nothing is wiped: the notes here may hold the only copy of edits (I1). */
export const VAULT_CHANGED = {
  title: 'This server now holds a different vault',
  detail: "Sync is stopped and the notes here are kept. To use the new vault, lock this browser below, then unlock it with the new vault's passphrase.",
};
/** The server has no vault any more. */
export const VAULT_MISSING = {
  title: 'This server has no vault',
  detail: 'Sync is stopped and the notes here are kept. To start over, lock this browser below.',
};

/** The server's revision is lower than one this device pulled: revisions only go up, so its vault is an older copy (a
 *  backup put back), or the server hides changes. Syncing on would lose changes: the revisions it gives out next are
 *  ones devices already passed, and they would skip them. */
export const VAULT_BEHIND = {
  title: 'This server went back to an older copy',
  detail:
    'Sync is stopped and the notes here are kept. Put the newest copy of the vault back on the server, then open Annoto again. ' +
    'With no newer copy, start a new vault from the desktop app: the self-hosting guide says how, under Upgrades and backups.',
};

export interface SyncStatus {
  /** update-required, vault-changed, vault-missing and vault-behind stop sync until the page starts again; paused, until start(). */
  state: 'idle' | 'syncing' | 'offline' | 'error' | 'paused' | 'update-required' | 'vault-changed' | 'vault-missing' | 'vault-behind';
  /** ISO time of the last cycle that finished. */
  lastSyncAt: string | null;
  /** Local changes not yet in the vault. */
  pending: number;
  /** Why the last cycle failed; null after a success. */
  error: string | null;
}

export interface SyncScheduler {
  /** Starts the triggers; after pause() or stop(), starts them again (Resume, a Lock that could not clear the keys). */
  start(): void;
  /** Asks a running cycle to end after its current request and waits for it; then no more cycles until start(). */
  stop(): Promise<void>;
  /** Stops as stop() does and says so in the status, until start(); local writes are still counted. Kept in memory
   *  only: Annoto opens syncing, so a pause nobody remembers cannot keep the devices apart. */
  pause(): Promise<void>;
  notifyWrite(): void;
  /** Runs a cycle now, even while backing off; resolves when it (or the follow-up it joined) is done. */
  syncNow(): Promise<void>;
  status(): SyncStatus;
  subscribe(cb: (s: SyncStatus) => void): () => void;
}

type Timer = ReturnType<typeof setTimeout>;

/** Why a cycle ended early: stop() was called (a Lock). The engine stops between two requests, so nothing is lost. */
export class SyncStoppedError extends Error {
  name = 'SyncStoppedError';
  constructor() {
    super('Sync was stopped');
  }
}

export interface SchedulerDeps {
  /** One sync cycle. A result shaped like the engine's ({ pull: { lastRev } }) tells the server rev it caught up to.
   *  `signal` is aborted by stop(): the cycle should end after the request in flight (engine RunOptions). */
  cycle(signal: AbortSignal): Promise<unknown>;
  /** The server's revision and the id of the vault it holds. */
  rev(): Promise<RevInfo>;
  /** The last server revision this device pulled (rows.ts LAST_PULLED_REV); 0 before the first pull. */
  pulledRev(): Promise<number>;
  /** The id of the vault this browser's keys open. */
  vaultId: string;
  pending(): Promise<number>;
  isVisible(): boolean;
  onVisible(cb: () => void): () => void;
  /** A failure outside the cycle that is not an expected one (default: the console). Never given row content. */
  warn?(message: string, error: unknown): void;
  timers?: { setTimeout: typeof setTimeout; clearTimeout: typeof clearTimeout; now(): number };
  /** How often the revision is polled while shown (default REV_POLL_MS); with `watch`, the fallback for a server
   *  without long polls. */
  pollMs?: number;
  /** A long poll of the revision (transport.watch): answered when the server moves past `after`. Then the poll goes
   *  again at once, and a change elsewhere is pulled within a second or two instead of at the next interval. */
  watch?(after: number, signal: AbortSignal): Promise<RevInfo>;
}

/** The default `warn`. */
export function warnInConsole(message: string, error: unknown): void {
  console.warn(`[annoto] ${message}:`, error);
}

// Looked up at call time, so fake timers installed after this module loaded still apply.
const globalTimers = {
  setTimeout: ((cb: () => void, ms?: number) => setTimeout(cb, ms)) as typeof setTimeout,
  clearTimeout: ((t?: Timer) => clearTimeout(t)) as typeof clearTimeout,
  now: () => Date.now(),
};

/** The database client is closed or its worker stopped (wasmClient.ts): what a Lock in progress looks like. */
const isDatabaseClosed = (e: unknown): boolean => e instanceof Error && /database (is closed|worker stopped)/i.test(e.message);

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** `work`, or the stop signal's reason as soon as it fires; the request itself may finish, unread (I3). */
function untilStopped<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const onStop = () => reject(signal.reason);
    signal.addEventListener('abort', onStop, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', onStop));
  });
}

function caughtUpRev(result: unknown): number | null {
  const rev = (result as { pull?: { lastRev?: unknown } } | null | undefined)?.pull?.lastRev;
  return typeof rev === 'number' ? rev : null;
}

export function createSyncScheduler(deps: SchedulerDeps): SyncScheduler {
  const timers = deps.timers ?? globalTimers;
  const warn = deps.warn ?? warnInConsole;
  const listeners = new Set<(s: SyncStatus) => void>();
  let status: SyncStatus = { state: 'idle', lastSyncAt: null, pending: 0, error: null };
  let started = false;
  let stopped = false;
  let paused = false; // stopped by pause()
  let blocked = false; // a vault from a newer version, or not this browser's vault: no more cycles
  let running: Promise<void> | null = null;
  let followUp = false;
  let failures = 0;
  let lastSeenRev: number | null = null;
  let writeTimer: Timer | null = null;
  let retryTimer: Timer | null = null;
  let pollTimer: Timer | null = null;
  /** Bumped by start() and stop(): a poll from before the latest one ends without scheduling the next. */
  let generation = 0;
  /** Aborted by stop(), so the running cycle ends after its current request (I3); replaced by start(). */
  let stopping = new AbortController();
  let stopWatching: (() => void) | null = null;

  /** A listener that throws is reported, never let through: it would stop the cycle it was told about (#36). */
  const update = (patch: Partial<SyncStatus>) => {
    status = { ...status, ...patch };
    for (const cb of listeners) {
      try {
        cb(status);
      } catch (e) {
        warn('a sync status listener failed', e);
      }
    }
  };
  /** What a cycle ended with; one that ends under a pause leaves "paused" standing. */
  const settle = (patch: Partial<SyncStatus>) => update(paused ? { ...patch, state: 'paused' } : patch);
  const cancel = (t: Timer | null): null => {
    if (t !== null) timers.clearTimeout(t);
    return null;
  };
  const halted = () => stopped || blocked;

  function cancelAll(): void {
    writeTimer = cancel(writeTimer);
    retryTimer = cancel(retryTimer);
    pollTimer = cancel(pollTimer);
    stopWatching?.();
    stopWatching = null;
    followUp = false;
  }

  async function refreshPending(): Promise<void> {
    try {
      const pending = await deps.pending();
      if (pending !== status.pending) update({ pending });
    } catch (e) {
      // A Lock closing the database is expected: the count stays as it was. Anything else is a bug worth seeing.
      if (!isDatabaseClosed(e)) warn('counting the changes waiting to sync failed', e);
    }
  }

  function backOff(): void {
    if (halted()) return;
    const delay = Math.min(BACKOFF_FIRST_MS * 2 ** (failures - 1), BACKOFF_MAX_MS);
    retryTimer = timers.setTimeout(() => {
      retryTimer = null;
      void request(false);
    }, delay);
  }

  /** True when the server holds this browser's vault. Otherwise sync stops for good, with its own status, and the
   *  local database stays as it is (no automatic wipe): Lock, in Settings › Sync, is the way on. */
  function sameVault(server: RevInfo): boolean {
    if (server.vaultId === deps.vaultId) return true;
    blocked = true;
    cancelAll();
    update({ state: server.vaultId === null ? 'vault-missing' : 'vault-changed', error: null });
    return false;
  }

  /** True when the server holds all this device pulled from it. Otherwise sync stops for good, as in sameVault. */
  function notBehind(server: RevInfo, pulled: number): boolean {
    if (server.rev >= pulled) return true;
    blocked = true;
    cancelAll();
    update({ state: 'vault-behind', error: null });
    return false;
  }

  /** One cycle, after the vault checks. Never throws: the outcome goes into the status. */
  async function runOnce(): Promise<void> {
    retryTimer = cancel(retryTimer);
    const { signal } = stopping;
    update({ state: 'syncing' });
    try {
      // Read before the server is asked: another tab may pull further while the answer is on its way.
      const pulled = await deps.pulledRev();
      signal.throwIfAborted();
      const server = await untilStopped(deps.rev(), signal);
      if (sameVault(server) && notBehind(server, pulled)) {
        const rev = caughtUpRev(await deps.cycle(signal));
        if (rev !== null) lastSeenRev = rev;
        failures = 0;
        settle({ state: 'idle', lastSyncAt: new Date(timers.now()).toISOString(), error: null });
      }
    } catch (e) {
      if (signal.aborted) {
        // Stopped between two requests: nothing failed, and the next start goes on from there.
        settle({ state: 'idle' });
      } else if (e instanceof SchemaMismatchError) {
        blocked = true;
        cancelAll();
        update({ state: 'update-required', error: e.message });
      } else {
        failures += 1;
        settle({ state: isNetworkError(e) ? 'offline' : 'error', error: messageOf(e) });
        backOff();
      }
    }
    await refreshPending();
  }

  /** Runs cycles while follow-ups come in. `running` is set before the first status update (a subscriber asking for
   *  a sync then joins this drain) and cleared in the same step that ends the loop (a trigger after it starts a new
   *  drain, never one that already ended). */
  function drain(): Promise<void> {
    let finished!: () => void;
    const run = new Promise<void>((resolve) => {
      finished = resolve;
    });
    running = run;
    void (async () => {
      try {
        do {
          followUp = false;
          await runOnce();
          // After a failure the back-off timer is the follow-up. A cycle cut by a pause leaves none, so a start() made
          // before it ended gets its cycle here.
        } while (followUp && retryTimer === null && !halted());
      } finally {
        followUp = false;
        running = null;
        finished();
      }
    })();
    return run;
  }

  /** `now`: Sync now and the page shown again, which do not wait for the back-off. */
  function request(now: boolean): Promise<void> {
    if (halted()) return running ?? Promise.resolve();
    if (running) {
      followUp = true;
      return running;
    }
    if (!now && retryTimer !== null) return Promise.resolve(); // backing off: the retry runs it
    return drain();
  }

  const pollMs = deps.pollMs ?? REV_POLL_MS;
  const schedulePoll = (delay = pollMs) => {
    const mine = generation;
    pollTimer = timers.setTimeout(() => void poll(mine), delay);
  };

  /** One poll of the chain started in `mine`. A stop() or start() while it waits for the server ends that chain: the
   *  answer is dropped and no next poll is scheduled, so a restart never leaves two chains polling. */
  async function poll(mine: number): Promise<void> {
    pollTimer = null;
    if (halted() || mine !== generation) return;
    let next = pollMs;
    if (deps.isVisible() && !running && retryTimer === null) {
      try {
        const started = timers.now();
        const after = lastSeenRev;
        const long = deps.watch !== undefined && after !== null;
        const server = long ? await untilStopped(deps.watch!(after, stopping.signal), stopping.signal) : await deps.rev();
        if (mine !== generation || !sameVault(server)) return;
        const moved = lastSeenRev !== null && server.rev !== lastSeenRev;
        lastSeenRev = server.rev;
        if (moved) void request(false);
        // Held and back with nothing new: listen again at once. Answered at once, the interval keeps it from spinning.
        else if (long && timers.now() - started >= LONG_POLL_HELD_MS) next = 0;
      } catch (e) {
        if (mine !== generation) return;
        // Offline: a cycle finds out too, so the line reads "Offline" (not the last "Synced") and backs off until the
        // server is back. Anything else (a 401, a server fault) is worth seeing.
        if (isNetworkError(e)) void request(false);
        else warn('asking the server for its revision failed', e);
      }
    }
    if (!halted()) schedulePoll(next);
  }

  async function halt(): Promise<void> {
    generation += 1;
    stopped = true;
    cancelAll();
    stopping.abort(new SyncStoppedError());
    await running;
  }

  return {
    start() {
      if (blocked || (started && !stopped)) return;
      generation += 1;
      started = true;
      stopped = false;
      paused = false;
      if (stopping.signal.aborted) stopping = new AbortController();
      stopWatching = deps.onVisible(() => void request(true));
      schedulePoll();
      void request(false);
    },
    async stop() {
      paused = false;
      await halt();
    },
    async pause() {
      if (!started || halted()) return;
      paused = true;
      update({ state: 'paused', error: null });
      await halt();
      await refreshPending(); // a write in the last second had its count cancelled with the triggers
    },
    notifyWrite() {
      // While sync is paused, or stopped for good (update-required, another vault), writes are still counted, for the
      // person and for Lock (M1).
      if (!started || (stopped && !paused)) return;
      writeTimer = cancel(writeTimer);
      writeTimer = timers.setTimeout(() => {
        writeTimer = null;
        void refreshPending();
        void request(false); // no cycle while halted
      }, WRITE_SETTLE_MS);
    },
    syncNow: () => request(true),
    status: () => status,
    subscribe(cb) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
  };
}
