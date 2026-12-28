// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SchemaMismatchError } from './incoming';
import { createSyncScheduler, WRITE_SETTLE_MS, type SyncScheduler } from './scheduler';
import { SyncTimeoutError } from './transport';
import type { RevInfo } from './protocol';

/** A promise the test settles by hand. */
function deferred<T = void>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** A cycle result as the engine returns it: the pull's last rev is the server rev the cycle caught up to. */
const caughtUp = (lastRev: number) => ({ push: {}, pull: { lastRev } });
/** The vault this browser's keys belong to. */
const VAULT = 'vault-1';
/** What GET /api/rev answers: the revision, and the vault the server holds. */
const at = (rev: number, vaultId: string | null = VAULT): RevInfo => ({ rev, vaultId });

interface Harness {
  scheduler: SyncScheduler;
  cycle: ReturnType<typeof vi.fn<(signal: AbortSignal) => Promise<unknown>>>;
  rev: ReturnType<typeof vi.fn<() => Promise<RevInfo>>>;
  pulledRev: ReturnType<typeof vi.fn<() => Promise<number>>>;
  pending: ReturnType<typeof vi.fn<() => Promise<number>>>;
  warn: ReturnType<typeof vi.fn<(message: string, error: unknown) => void>>;
  visible: { value: boolean };
  showPage(): void;
}

function harness(
  cycle: (signal: AbortSignal) => Promise<unknown> = async () => caughtUp(1),
  pollMs?: number,
  watch?: (after: number, signal: AbortSignal) => Promise<RevInfo>,
): Harness {
  const visible = { value: true };
  let onShown: (() => void) | null = null;
  const h = {
    cycle: vi.fn(cycle),
    rev: vi.fn(async () => at(1)),
    pulledRev: vi.fn(async () => 0),
    pending: vi.fn(async () => 0),
    warn: vi.fn<(message: string, error: unknown) => void>(),
    visible,
  };
  const scheduler = createSyncScheduler({
    cycle: h.cycle,
    rev: h.rev,
    pulledRev: h.pulledRev,
    vaultId: VAULT,
    pending: h.pending,
    isVisible: () => visible.value,
    onVisible: (cb) => {
      onShown = cb;
      return () => {
        onShown = null;
      };
    },
    warn: h.warn,
    pollMs,
    watch,
  });
  return {
    ...h,
    scheduler,
    showPage() {
      visible.value = true;
      onShown?.();
    },
  };
}

const flush = () => vi.advanceTimersByTimeAsync(0);
/** The real one, taken before the fake timers are installed: lets Node report unhandled rejections. */
const realSetImmediate = setImmediate;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('sync scheduler', () => {
  it('cycles at start and 1 s after the last write, coalescing bursts', async () => {
    const h = harness();
    h.scheduler.start();
    await flush();
    expect(h.cycle).toHaveBeenCalledTimes(1);

    h.scheduler.notifyWrite();
    await vi.advanceTimersByTimeAsync(WRITE_SETTLE_MS - 300);
    h.scheduler.notifyWrite(); // a burst: the wait counts again from the last write
    await vi.advanceTimersByTimeAsync(WRITE_SETTLE_MS - 1);
    expect(h.cycle).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(h.cycle).toHaveBeenCalledTimes(2);

    // The pending count is read again once a write settles.
    expect(h.pending).toHaveBeenCalled();
    await h.scheduler.stop();
  });

  it('polls rev every 5 s only while visible and cycles on change', async () => {
    const h = harness();
    h.scheduler.start();
    await flush();
    expect(h.cycle).toHaveBeenCalledTimes(1); // caught up to rev 1

    // Every cycle starts with one rev() too (the vault check, I1): 1 so far.
    await vi.advanceTimersByTimeAsync(5000);
    expect(h.rev).toHaveBeenCalledTimes(2);
    expect(h.cycle).toHaveBeenCalledTimes(1); // same rev: nothing to pull

    h.rev.mockResolvedValue(at(2));
    h.cycle.mockImplementation(async () => caughtUp(2));
    await vi.advanceTimersByTimeAsync(5000);
    expect(h.rev).toHaveBeenCalledTimes(4); // the poll, then the cycle's check
    expect(h.cycle).toHaveBeenCalledTimes(2);

    // Hidden: no polls at all.
    h.visible.value = false;
    h.rev.mockResolvedValue(at(3));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(h.rev).toHaveBeenCalledTimes(4);
    expect(h.cycle).toHaveBeenCalledTimes(2);

    // Shown again: a cycle at once, then the polls resume.
    h.cycle.mockImplementation(async () => caughtUp(3));
    h.showPage();
    await flush();
    expect(h.cycle).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(5000);
    expect(h.rev).toHaveBeenCalledTimes(6);
    expect(h.cycle).toHaveBeenCalledTimes(3); // rev 3 is what the cycle caught up to
    await h.scheduler.stop();
  });

  it('never runs two cycles at once; a trigger during a cycle causes exactly one follow-up', async () => {
    const gates = [deferred<unknown>(), deferred<unknown>()];
    let running = 0;
    let most = 0;
    let call = 0;
    const h = harness(async () => {
      running += 1;
      most = Math.max(most, running);
      const gate = gates[call++] ?? deferred<unknown>();
      try {
        return await gate.promise;
      } finally {
        running -= 1;
      }
    });
    h.scheduler.start();
    await flush();
    expect(h.cycle).toHaveBeenCalledTimes(1);
    expect(h.scheduler.status().state).toBe('syncing');

    // Several triggers while the first cycle runs.
    const manual = h.scheduler.syncNow();
    h.scheduler.notifyWrite();
    await vi.advanceTimersByTimeAsync(2000);
    h.showPage();
    void h.scheduler.syncNow();
    await flush();
    expect(h.cycle).toHaveBeenCalledTimes(1);

    gates[0].resolve(caughtUp(1));
    await flush();
    expect(h.cycle).toHaveBeenCalledTimes(2); // the one follow-up
    gates[1].resolve(caughtUp(1));
    await manual; // Sync now resolves once the follow-up it joined is done
    await flush();
    expect(h.cycle).toHaveBeenCalledTimes(2);
    expect(most).toBe(1);
    expect(h.scheduler.status().state).toBe('idle');
    await h.scheduler.stop();
  });

  it('backs off 30 s, 60 s, … capped at 600 s and resets on success', async () => {
    const h = harness(async () => {
      throw new Error('Sync GET /api/pull failed: 500 boom');
    });
    h.scheduler.start();
    await flush();
    expect(h.cycle).toHaveBeenCalledTimes(1);
    expect(h.scheduler.status()).toMatchObject({ state: 'error', error: 'Sync GET /api/pull failed: 500 boom' });

    for (const delay of [30_000, 60_000, 120_000, 240_000, 480_000, 600_000, 600_000]) {
      const calls = h.cycle.mock.calls.length;
      // While backing off, writes and polls do not cycle early.
      h.scheduler.notifyWrite();
      await vi.advanceTimersByTimeAsync(delay - 1);
      expect(h.cycle, `before ${delay} ms`).toHaveBeenCalledTimes(calls);
      await vi.advanceTimersByTimeAsync(1);
      expect(h.cycle, `at ${delay} ms`).toHaveBeenCalledTimes(calls + 1);
    }

    // A success resets the back-off and the error.
    h.cycle.mockImplementation(async () => caughtUp(1));
    await vi.advanceTimersByTimeAsync(600_000);
    expect(h.scheduler.status()).toMatchObject({ state: 'idle', error: null });
    expect(h.scheduler.status().lastSyncAt).not.toBeNull();

    // The next failure waits 30 s again.
    h.cycle.mockImplementation(async () => {
      throw new TypeError('Failed to fetch');
    });
    h.scheduler.notifyWrite();
    await vi.advanceTimersByTimeAsync(WRITE_SETTLE_MS);
    expect(h.scheduler.status().state).toBe('offline'); // a network failure, not an error
    const calls = h.cycle.mock.calls.length;
    await vi.advanceTimersByTimeAsync(29_999);
    expect(h.cycle).toHaveBeenCalledTimes(calls);
    await vi.advanceTimersByTimeAsync(1);
    expect(h.cycle).toHaveBeenCalledTimes(calls + 1);
    await h.scheduler.stop();
  });

  it('Sync now runs at once, even while backing off', async () => {
    const h = harness(async () => {
      throw new Error('down');
    });
    h.scheduler.start();
    await flush();
    h.cycle.mockImplementation(async () => caughtUp(1));
    await h.scheduler.syncNow();
    expect(h.cycle).toHaveBeenCalledTimes(2);
    expect(h.scheduler.status().state).toBe('idle');
    await h.scheduler.stop();
  });

  it('SchemaMismatchError sets update-required and stops cycling', async () => {
    const h = harness(async () => {
      throw new SchemaMismatchError();
    });
    const seen: string[] = [];
    h.scheduler.subscribe((s) => seen.push(s.state));
    h.scheduler.start();
    await flush();
    expect(h.scheduler.status().state).toBe('update-required');
    expect(seen).toEqual(['syncing', 'update-required']);

    h.scheduler.notifyWrite();
    h.showPage();
    await h.scheduler.syncNow();
    h.rev.mockResolvedValue(at(99));
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(h.cycle).toHaveBeenCalledTimes(1);
    expect(h.rev).toHaveBeenCalledTimes(1); // the first cycle's vault check; no poll after
    expect(h.scheduler.status().state).toBe('update-required');
  });

  it('after update-required, a write still updates the count of changes waiting, without a cycle (M1)', async () => {
    const h = harness(async () => {
      throw new SchemaMismatchError();
    });
    h.scheduler.start();
    await flush();
    expect(h.scheduler.status()).toMatchObject({ state: 'update-required', pending: 0 });

    h.pending.mockResolvedValue(2); // edits made while sync is paused
    h.scheduler.notifyWrite();
    await vi.advanceTimersByTimeAsync(2000);
    expect(h.scheduler.status()).toMatchObject({ state: 'update-required', pending: 2 });
    expect(h.cycle).toHaveBeenCalledTimes(1);
  });

  it('a status listener that throws neither stops a cycle nor hides its failure (#36)', async () => {
    const h = harness(async () => {
      throw new Error('Sync GET /api/pull failed: 500 boom');
    });
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      h.scheduler.subscribe(() => {
        throw new Error('listener bug');
      });
      h.scheduler.start();
      await flush();

      expect(h.cycle).toHaveBeenCalledTimes(1);
      expect(h.scheduler.status()).toMatchObject({ state: 'error', error: 'Sync GET /api/pull failed: 500 boom' });
      expect(h.warn).toHaveBeenCalledWith(expect.stringMatching(/listener/), expect.objectContaining({ message: 'listener bug' }));
      await vi.advanceTimersByTimeAsync(30_000); // the back-off still runs
      expect(h.cycle).toHaveBeenCalledTimes(2);
      await h.scheduler.stop();
      await new Promise((resolve) => realSetImmediate(resolve));
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });

  it('stop() waits for the running cycle and allows no further cycle', async () => {
    const gate = deferred<unknown>();
    const h = harness(() => gate.promise);
    h.scheduler.start();
    await flush();
    h.scheduler.notifyWrite(); // would be a follow-up

    let stopped = false;
    const stopping = h.scheduler.stop().then(() => {
      stopped = true;
    });
    await flush();
    expect(stopped).toBe(false);

    gate.reject(new Error('cut'));
    await stopping;
    expect(stopped).toBe(true);

    h.scheduler.notifyWrite();
    h.showPage();
    await h.scheduler.syncNow();
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(h.cycle).toHaveBeenCalledTimes(1);
  });

  it('reports the pending count and tells subscribers, until they unsubscribe', async () => {
    const h = harness();
    h.pending.mockResolvedValue(3);
    const states: string[] = [];
    const off = h.scheduler.subscribe((s) => states.push(`${s.state}:${s.pending}`));
    h.scheduler.start();
    await flush();
    expect(h.scheduler.status()).toMatchObject({ state: 'idle', pending: 3, error: null });
    expect(states).toContain('idle:3');
    off();
    const before = states.length;
    await h.scheduler.syncNow();
    expect(states.length).toBe(before);
    await h.scheduler.stop();
  });

  it('a trigger arriving just as a cycle ends is never lost', async () => {
    // The trigger lands 0…11 microtasks after the cycle's last step: every hop between the loop ending and the
    // scheduler being free again is covered.
    for (let hops = 0; hops < 12; hops += 1) {
      const h = harness();
      let armed = true;
      h.pending.mockImplementation(async () => {
        if (armed) {
          armed = false;
          let later = Promise.resolve();
          for (let i = 0; i < hops; i += 1) later = later.then(() => {});
          void later.then(() => h.scheduler.syncNow());
        }
        return 0;
      });
      await h.scheduler.syncNow();
      await flush();
      expect(h.cycle, `trigger ${hops} microtasks late`).toHaveBeenCalledTimes(2);
      await h.scheduler.stop();
    }
  });

  it('a subscriber asking for a sync as a cycle starts gets the one follow-up, not a second cycle at once', async () => {
    const gates = [deferred<unknown>(), deferred<unknown>()];
    let running = 0;
    let most = 0;
    let call = 0;
    const h = harness(async () => {
      running += 1;
      most = Math.max(most, running);
      try {
        return await (gates[call++] ?? deferred<unknown>()).promise;
      } finally {
        running -= 1;
      }
    });
    let asked = false;
    h.scheduler.subscribe((s) => {
      if (s.state === 'syncing' && !asked) {
        asked = true;
        void h.scheduler.syncNow();
      }
    });
    h.scheduler.start();
    await flush();
    expect(h.cycle).toHaveBeenCalledTimes(1);
    gates[0].resolve(caughtUp(1));
    await flush();
    expect(h.cycle).toHaveBeenCalledTimes(2);
    gates[1].resolve(caughtUp(1));
    await flush();
    expect(most).toBe(1);
    await h.scheduler.stop();
  });

  it('the page shown again cycles at once, even while backing off', async () => {
    const h = harness(async () => {
      throw new Error('down');
    });
    h.scheduler.start();
    await flush();
    expect(h.cycle).toHaveBeenCalledTimes(1);
    h.visible.value = false;
    await vi.advanceTimersByTimeAsync(10_000);
    h.showPage();
    await flush();
    expect(h.cycle).toHaveBeenCalledTimes(2);
    await h.scheduler.stop();
  });

  it('a poll that cannot reach the server shows offline, not the last "synced"', async () => {
    const h = harness();
    h.scheduler.start();
    await flush();
    expect(h.scheduler.status()).toMatchObject({ state: 'idle', lastSyncAt: expect.any(String) });

    h.rev.mockRejectedValue(new TypeError('Failed to fetch')); // the server went away while nothing was written
    await vi.advanceTimersByTimeAsync(5000);
    expect(h.scheduler.status().state).toBe('offline');
    expect(h.warn).not.toHaveBeenCalled();
    await h.scheduler.stop();
  });

  it('stays quiet about the expected failures of a poll or a pending count, and reports the others', async () => {
    const h = harness();
    h.scheduler.start();
    await flush();

    h.rev.mockRejectedValueOnce(new TypeError('Failed to fetch')); // offline
    await vi.advanceTimersByTimeAsync(5000);
    expect(h.warn).not.toHaveBeenCalled();
    h.rev.mockRejectedValueOnce(new Error('Sync GET /api/rev failed: 401 Unauthorized'));
    await vi.advanceTimersByTimeAsync(5000);
    expect(h.warn).toHaveBeenCalledTimes(1);
    expect(h.warn.mock.calls[0][1]).toMatchObject({ message: expect.stringContaining('401') });

    h.pending.mockRejectedValueOnce(new Error('The database is closed')); // Lock in progress
    await h.scheduler.syncNow();
    expect(h.warn).toHaveBeenCalledTimes(1);
    h.pending.mockRejectedValueOnce(new Error('no such table: sync_rows'));
    await h.scheduler.syncNow();
    expect(h.warn).toHaveBeenCalledTimes(2);
    await h.scheduler.stop();
  });

  it('a restart while a poll waits for the server leaves one poll every 5 s, not two', async () => {
    const h = harness();
    h.scheduler.start();
    await flush();
    const answer = deferred<RevInfo>();
    h.rev.mockImplementationOnce(() => answer.promise);
    await vi.advanceTimersByTimeAsync(5000); // the poll is now waiting for rev()
    expect(h.rev).toHaveBeenCalledTimes(2); // the first cycle's vault check, then the poll

    await h.scheduler.stop();
    h.scheduler.start(); // a Lock whose key clear failed
    await flush();
    answer.resolve(at(1)); // the old poll ends after the restart
    await flush();

    const before = h.rev.mock.calls.length;
    await vi.advanceTimersByTimeAsync(5000 * 4);
    expect(h.rev.mock.calls.length - before).toBe(4);
    await h.scheduler.stop();
  });

  it('a cycle starts by checking the vault: another vault on the server stops sync for good (I1)', async () => {
    const h = harness();
    h.rev.mockResolvedValue(at(1, 'vault-2')); // the vault was reset on the server
    const seen: string[] = [];
    h.scheduler.subscribe((s) => seen.push(s.state));
    h.scheduler.start();
    await flush();

    expect(h.cycle).not.toHaveBeenCalled(); // nothing pushed into the other vault, nothing pulled from it
    expect(h.scheduler.status()).toMatchObject({ state: 'vault-changed', error: null });
    expect(seen).toEqual(['syncing', 'vault-changed']);

    h.scheduler.notifyWrite();
    h.showPage();
    await h.scheduler.syncNow();
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(h.cycle).not.toHaveBeenCalled();
    expect(h.rev).toHaveBeenCalledTimes(1); // no poll either
    expect(h.scheduler.status().state).toBe('vault-changed');
  });

  it('a server behind what this device already pulled stops sync before anything is sent', async () => {
    const h = harness();
    h.pulledRev.mockResolvedValue(9);
    h.rev.mockResolvedValue(at(8)); // an old backup put back, or a server hiding changes
    h.scheduler.start();
    await flush();
    expect(h.cycle).not.toHaveBeenCalled();
    expect(h.scheduler.status()).toMatchObject({ state: 'vault-behind', error: null });

    h.rev.mockResolvedValue(at(20)); // new changes on the old copy do not make it whole
    h.scheduler.notifyWrite();
    await h.scheduler.syncNow();
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(h.cycle).not.toHaveBeenCalled();
    expect(h.scheduler.status().state).toBe('vault-behind');
  });

  it('a server at the same revision syncs, and one that goes back while Annoto is open is caught by the poll', async () => {
    const h = harness(async () => caughtUp(9));
    h.pulledRev.mockResolvedValue(9);
    h.rev.mockResolvedValue(at(9));
    h.scheduler.start();
    await flush();
    expect(h.cycle).toHaveBeenCalledTimes(1);
    expect(h.scheduler.status().state).toBe('idle');

    h.rev.mockResolvedValue(at(3));
    await vi.advanceTimersByTimeAsync(5000);
    expect(h.cycle).toHaveBeenCalledTimes(1);
    expect(h.scheduler.status().state).toBe('vault-behind');
  });

  it('reads the pulled revision before asking the server, so a pull in between is no false alarm', async () => {
    const h = harness();
    let pulled = 5;
    h.pulledRev.mockImplementation(async () => pulled);
    h.rev.mockImplementation(async () => {
      pulled = 6; // another tab pulls while the answer is on its way
      return at(5);
    });
    h.scheduler.start();
    await flush();
    expect(h.scheduler.status().state).toBe('idle');
    await h.scheduler.stop();
  });

  it('a poll that finds no vault on the server stops sync for good (I1)', async () => {
    const h = harness();
    h.scheduler.start();
    await flush();
    expect(h.cycle).toHaveBeenCalledTimes(1);

    h.rev.mockResolvedValue(at(0, null)); // vault.db deleted
    await vi.advanceTimersByTimeAsync(5000);
    expect(h.scheduler.status()).toMatchObject({ state: 'vault-missing' });
    const polls = h.rev.mock.calls.length;
    await h.scheduler.syncNow();
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(h.cycle).toHaveBeenCalledTimes(1);
    expect(h.rev).toHaveBeenCalledTimes(polls);
  });

  it('a vault check that cannot reach the server is offline, and the cycle waits for it', async () => {
    const h = harness();
    h.rev.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    h.scheduler.start();
    await flush();
    expect(h.cycle).not.toHaveBeenCalled();
    expect(h.scheduler.status().state).toBe('offline');
    await vi.advanceTimersByTimeAsync(30_000);
    expect(h.cycle).toHaveBeenCalledTimes(1);
    expect(h.scheduler.status().state).toBe('idle');
    await h.scheduler.stop();
  });

  it('a request that timed out reads as offline, not as a failure (I3)', async () => {
    const h = harness(async () => {
      throw new SyncTimeoutError('Sync GET /api/pull got no answer within 120 s');
    });
    h.scheduler.start();
    await flush();
    expect(h.scheduler.status()).toMatchObject({ state: 'offline' });
    await vi.advanceTimersByTimeAsync(30_000); // and backs off like any offline cycle
    expect(h.cycle).toHaveBeenCalledTimes(2);
    await h.scheduler.stop();
  });

  it('pause() holds every trigger and still counts what waits; start() goes on from there', async () => {
    const h = harness();
    h.scheduler.start();
    await flush();
    expect(h.cycle).toHaveBeenCalledTimes(1);
    const synced = h.scheduler.status().lastSyncAt;

    await h.scheduler.pause();
    expect(h.scheduler.status()).toMatchObject({ state: 'paused', lastSyncAt: synced, error: null });
    h.pending.mockResolvedValue(2);
    h.scheduler.notifyWrite();
    await vi.advanceTimersByTimeAsync(WRITE_SETTLE_MS);
    expect(h.scheduler.status()).toMatchObject({ state: 'paused', pending: 2 });
    h.showPage();
    await h.scheduler.syncNow();
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(h.cycle).toHaveBeenCalledTimes(1);
    expect(h.rev).toHaveBeenCalledTimes(1); // no poll either

    h.pending.mockResolvedValue(0);
    h.scheduler.start();
    await flush();
    expect(h.cycle).toHaveBeenCalledTimes(2);
    expect(h.scheduler.status()).toMatchObject({ state: 'idle', pending: 0 });
    await h.scheduler.stop();
  });

  it('pause() in the middle of a cycle reads paused at once, and stays so when that cycle ends', async () => {
    const running = deferred<unknown>();
    const h = harness(() => running.promise);
    const seen: string[] = [];
    h.scheduler.subscribe((s) => seen.push(s.state));
    h.scheduler.start();
    await flush();

    const pausing = h.scheduler.pause();
    expect(h.scheduler.status().state).toBe('paused');
    running.resolve(caughtUp(1)); // its last request was already done
    await pausing;
    expect(h.scheduler.status().state).toBe('paused');
    expect(h.scheduler.status().lastSyncAt).not.toBeNull();
    expect([...new Set(seen)]).toEqual(['syncing', 'paused']);
  });

  it('resuming before the paused cycle has ended runs a new one after it', async () => {
    const h = harness((signal) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => setTimeout(() => reject(signal.reason), 10))));
    h.scheduler.start();
    await flush();
    void h.scheduler.pause();
    h.cycle.mockImplementation(async () => caughtUp(1));
    h.scheduler.start();
    await vi.advanceTimersByTimeAsync(10);
    expect(h.cycle).toHaveBeenCalledTimes(2);
    expect(h.scheduler.status().state).toBe('idle');
    await h.scheduler.stop();
  });

  it('pause() leaves a sync that stopped for good as it is, and stop() ends a pause', async () => {
    const h = harness();
    h.scheduler.start();
    await flush();
    await h.scheduler.pause();
    await h.scheduler.stop(); // Disconnect, or Lock
    const counted = h.pending.mock.calls.length;
    h.scheduler.notifyWrite();
    await vi.advanceTimersByTimeAsync(WRITE_SETTLE_MS);
    expect(h.pending).toHaveBeenCalledTimes(counted);

    const gone = harness();
    gone.rev.mockResolvedValue(at(0, null));
    gone.scheduler.start();
    await flush();
    await gone.scheduler.pause();
    expect(gone.scheduler.status().state).toBe('vault-missing');
  });

  it('stop() asks the running cycle to end after its current request, and that end is no failure (I3)', async () => {
    const signals: AbortSignal[] = [];
    // The engine: it stops at its next check of the signal, once the request in flight is done.
    const h = harness(
      (signal) =>
        new Promise((_resolve, reject) => {
          signals.push(signal);
          signal.addEventListener('abort', () => setTimeout(() => reject(signal.reason), 10));
        }),
    );
    h.scheduler.start();
    await flush();
    expect(signals[0].aborted).toBe(false);

    let stopped = false;
    const stopping = h.scheduler.stop().then(() => {
      stopped = true;
    });
    expect(signals[0].aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(10);
    await stopping;
    expect(stopped).toBe(true);
    expect(h.scheduler.status()).toMatchObject({ state: 'idle', error: null });
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(h.cycle).toHaveBeenCalledTimes(1); // no back-off retry after a stop

    // Started again (a Lock whose key clear failed): the next cycle gets a signal of its own.
    h.cycle.mockImplementation(async () => caughtUp(1));
    h.scheduler.start();
    await flush();
    expect(h.cycle).toHaveBeenCalledTimes(2);
    expect(h.cycle.mock.calls[1][0].aborted).toBe(false);
    await h.scheduler.stop();
  });

  it('start() after stop() syncs again (a Lock whose key clear failed)', async () => {
    const h = harness();
    h.scheduler.start();
    await flush();
    await h.scheduler.stop();
    expect(h.cycle).toHaveBeenCalledTimes(1);

    h.scheduler.start();
    await flush();
    expect(h.cycle).toHaveBeenCalledTimes(2);
    h.scheduler.notifyWrite();
    await vi.advanceTimersByTimeAsync(2000);
    expect(h.cycle).toHaveBeenCalledTimes(3);
    await h.scheduler.stop();
  });
});

describe('poll interval', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('polls the revision at the interval it is given (the Mac: 30 s)', async () => {
    const h = harness(undefined, 30_000);
    h.scheduler.start();
    await flush();
    const afterStart = h.rev.mock.calls.length;
    await vi.advanceTimersByTimeAsync(29_000);
    expect(h.rev.mock.calls.length).toBe(afterStart);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(h.rev.mock.calls.length).toBe(afterStart + 1);
    await h.scheduler.stop();
  });
});

describe('stop during the cycle-start revision check', () => {
  it('stop() does not wait for a revision request that hangs', async () => {
    const h = harness();
    h.rev.mockImplementation(() => new Promise<RevInfo>(() => {})); // the server never answers
    h.scheduler.start();
    await flush();
    let stopped = false;
    void h.scheduler.stop().then(() => (stopped = true));
    await flush();
    expect(stopped).toBe(true);
    expect(h.cycle).not.toHaveBeenCalled();
  });
});

describe('long polls', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('a change on the server starts a cycle as soon as the long poll answers, not at the next interval', async () => {
    let answer: ((r: RevInfo) => void) | null = null;
    const watch = vi.fn((_after: number) => new Promise<RevInfo>((resolve) => (answer = resolve)));
    const h = harness(async () => caughtUp(1), undefined, watch);
    h.scheduler.start();
    await flush();
    expect(h.cycle).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(watch).toHaveBeenCalledWith(1, expect.anything());

    answer!(at(2));
    await flush();
    expect(h.cycle).toHaveBeenCalledTimes(2);
    await h.scheduler.stop();
  });

  it('a long poll that held and came back with nothing new goes again at once', async () => {
    const watch = vi.fn(() => new Promise<RevInfo>((resolve) => setTimeout(() => resolve(at(1)), 20_000)));
    const h = harness(async () => caughtUp(1), undefined, watch);
    h.scheduler.start();
    await flush();
    await vi.advanceTimersByTimeAsync(5000 + 20_000);
    await vi.advanceTimersByTimeAsync(1);
    expect(watch).toHaveBeenCalledTimes(2);
    await h.scheduler.stop();
  });

  it('a server that answers at once (no long polls) is asked again only after the interval', async () => {
    const watch = vi.fn(async () => at(1));
    const h = harness(async () => caughtUp(1), undefined, watch);
    h.scheduler.start();
    await flush();
    await vi.advanceTimersByTimeAsync(5000);
    expect(watch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(4000);
    expect(watch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(watch).toHaveBeenCalledTimes(2);
    await h.scheduler.stop();
  });

  it('stop() ends a waiting long poll at once', async () => {
    const watch = vi.fn((_after: number, signal: AbortSignal) => new Promise<RevInfo>((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason))));
    const h = harness(async () => caughtUp(1), undefined, watch);
    h.scheduler.start();
    await flush();
    await vi.advanceTimersByTimeAsync(5000);
    let stopped = false;
    void h.scheduler.stop().then(() => (stopped = true));
    await flush();
    expect(stopped).toBe(true);
    expect(h.warn).not.toHaveBeenCalled();
  });
});
