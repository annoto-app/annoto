import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createSyncScheduler, type SyncScheduler, type SyncStatus } from '../../lib/sync/scheduler';
import type { SyncController } from '../../lib/sync/lock';
import { SyncSection } from './SyncSection';

const NOW = Date.parse('2026-11-07T12:00:00Z');

/** A scheduler that only reports the status it is given. */
function fakeScheduler(status: Partial<SyncStatus>): SyncScheduler & { set(s: Partial<SyncStatus>): void } {
  let current: SyncStatus = { state: 'idle', lastSyncAt: null, pending: 0, error: null, ...status };
  const listeners = new Set<(s: SyncStatus) => void>();
  return {
    start: vi.fn(),
    stop: vi.fn(async () => {}),
    pause: vi.fn(async () => {}),
    notifyWrite: vi.fn(),
    syncNow: vi.fn(async () => {}),
    status: () => current,
    subscribe(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    set(s) {
      current = { ...current, ...s };
      for (const l of listeners) l(current);
    },
  };
}

function controllerFor(scheduler: SyncScheduler, order: string[] = [], pending = async () => scheduler.status().pending): SyncController {
  return {
    scheduler,
    pending: vi.fn(pending),
    changePassphrase: vi.fn(async () => {}),
    deviceId: 'this-device',
    markLocking: vi.fn(async () => void order.push('mark')),
    keyStore: { clear: vi.fn(async () => void order.push('clear')) },
    db: { wipe: vi.fn(async () => void order.push('wipe')) },
    reload: vi.fn(() => void order.push('reload')),
  };
}

/** The dialog's Lock button, once it can be pressed (after the dialog counted the changes waiting). */
async function lockButton(): Promise<HTMLElement> {
  const button = screen.getByRole('button', { name: 'Lock' });
  await waitFor(() => expect(button).toBeEnabled());
  return button;
}
const minutesAgo = (m: number) => new Date(NOW - m * 60_000).toISOString();
/** The visible status row, the page's first (the live region repeats some of its words for screen readers). */
const row = () => within(screen.getAllByRole('listitem')[0]);

describe('SyncSection', () => {
  it('shows pending count and last sync', () => {
    const scheduler = fakeScheduler({ state: 'idle', lastSyncAt: minutesAgo(5), pending: 2 });
    render(<SyncSection controller={controllerFor(scheduler)} now={() => NOW} />);
    expect(screen.getByRole('heading', { level: 2, name: 'Sync' })).toBeInTheDocument();
    expect(row().getByText('Synced 5 min ago')).toBeInTheDocument();
    expect(row().getByText('2 changes waiting')).toBeInTheDocument();

    act(() => scheduler.set({ state: 'offline', pending: 1, error: 'Failed to fetch' }));
    expect(row().getByText("Can't reach the server")).toBeInTheDocument();
    expect(row().getByText('1 change waiting')).toBeInTheDocument();
    act(() => scheduler.set({ pending: 0 }));
    expect(row().getByText(/gave no answer/)).toBeInTheDocument();

    const network = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    act(() => void window.dispatchEvent(new Event('offline')));
    expect(row().getByText('Offline')).toBeInTheDocument();
    network.mockRestore();
    act(() => void window.dispatchEvent(new Event('online')));

    act(() => scheduler.set({ state: 'error', error: 'Sync POST /api/push failed: 500' }));
    expect(row().getByText('The server had a problem (500). Annoto keeps trying.')).toBeInTheDocument();

    act(() => scheduler.set({ state: 'syncing' }));
    expect(row().getByText('Syncing…')).toBeInTheDocument();

    act(() => scheduler.set({ state: 'update-required' }));
    expect(row().getByText('Update Annoto on this device')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sync now' })).toBeDisabled();
  });

  it('a server that holds another vault, or none, gets its own status pointing to Lock, and Sync now is off (I1)', () => {
    const scheduler = fakeScheduler({ state: 'vault-changed', lastSyncAt: minutesAgo(5), pending: 1 });
    render(<SyncSection controller={controllerFor(scheduler)} now={() => NOW} />);
    expect(row().getByText('This server now holds a different vault')).toBeInTheDocument();
    expect(row().getByText(/notes here are kept.*lock this browser below/i)).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('This server now holds a different vault');
    expect(screen.getByRole('button', { name: 'Sync now' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Lock this browser' })).toBeEnabled();

    act(() => scheduler.set({ state: 'vault-missing' }));
    expect(row().getByText('This server has no vault')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sync now' })).toBeDisabled();

    act(() => scheduler.set({ state: 'vault-behind' }));
    expect(row().getByText('This server went back to an older copy')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('This server went back to an older copy');
    expect(screen.getByRole('button', { name: 'Sync now' })).toBeDisabled();
  });

  it('the Lock dialog counts the changes waiting when it opens, not from the last sync (M1)', async () => {
    // The status still says 0 (sync paused, or a write in the last 2 s); the database holds 3 unsynced changes.
    const scheduler = fakeScheduler({ state: 'update-required', pending: 0 });
    let count!: (n: number) => void;
    const controller = controllerFor(scheduler, [], () => new Promise<number>((resolve) => (count = resolve)));
    render(<SyncSection controller={controller} now={() => NOW} />);

    fireEvent.click(screen.getByRole('button', { name: 'Lock this browser' }));
    expect(controller.pending).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Lock' })).toBeDisabled(); // not before the count is in
    await act(async () => count(3));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('3 changes not synced yet will be lost');
    expect(screen.getByRole('button', { name: 'Lock' })).toBeEnabled();
  });

  it('says what is encrypted and what is not, and what Lock deletes (I4)', () => {
    render(<SyncSection controller={controllerFor(fakeScheduler({}))} now={() => NOW} />);
    expect(screen.queryByText(/encrypted copy/)).toBeNull();
    expect(screen.getByText(/Notes are encrypted before they leave this browser\. It keeps its own readable copy/)).toBeInTheDocument();
    expect(screen.getByText(/For a computer you don't control/)).toBeInTheDocument();
    expect(screen.getByText(/deletes this browser's copy and any changes not synced yet/)).toBeInTheDocument();
  });

  it('says when this browser has not synced yet, and when everything is in sync', () => {
    const scheduler = fakeScheduler({ state: 'idle', lastSyncAt: null, pending: 0 });
    render(<SyncSection controller={controllerFor(scheduler)} now={() => NOW} />);
    expect(row().getByText('Not synced yet')).toBeInTheDocument();
    act(() => scheduler.set({ lastSyncAt: new Date(NOW - 10_000).toISOString() }));
    expect(row().getByText('Synced just now')).toBeInTheDocument();
    expect(row().getByText('Everything is in sync')).toBeInTheDocument();
  });

  it('Sync now calls syncNow', () => {
    const scheduler = fakeScheduler({});
    render(<SyncSection controller={controllerFor(scheduler)} now={() => NOW} />);
    fireEvent.click(screen.getByRole('button', { name: 'Sync now' }));
    expect(scheduler.syncNow).toHaveBeenCalledTimes(1);
  });

  it('a paused sync offers Resume in place of Sync now', () => {
    const scheduler = fakeScheduler({ state: 'paused', pending: 2 });
    render(<SyncSection controller={controllerFor(scheduler)} now={() => NOW} />);
    expect(row().getByText('Sync paused')).toBeInTheDocument();
    expect(row().getByText('2 changes waiting')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sync now' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    expect(scheduler.start).toHaveBeenCalledOnce();
  });

  it('Lock asks for confirmation; Cancel leaves everything as it was', async () => {
    const order: string[] = [];
    const scheduler = fakeScheduler({});
    const controller = controllerFor(scheduler, order);
    render(<SyncSection controller={controller} now={() => NOW} />);

    fireEvent.click(screen.getByRole('button', { name: 'Lock this browser' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Lock this browser?' });
    expect(dialog).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()); // after its fade
    expect(scheduler.stop).not.toHaveBeenCalled();
    expect(order).toEqual([]);
  });

  it('Lock asks for confirmation, then stops the scheduler, clears keys and wipes the database in that order', async () => {
    const order: string[] = [];
    const scheduler = fakeScheduler({});
    scheduler.stop = vi.fn(async () => void order.push('stop'));
    const controller = controllerFor(scheduler, order);
    render(<SyncSection controller={controller} now={() => NOW} />);

    fireEvent.click(screen.getByRole('button', { name: 'Lock this browser' }));
    expect(order).toEqual([]); // nothing before the confirmation
    fireEvent.click(await lockButton());
    await waitFor(() => expect(order).toEqual(['stop', 'mark', 'clear', 'wipe', 'reload']));
  });

  it('Lock waits for a Sync now in flight: the scheduler stop resolves first', async () => {
    const order: string[] = [];
    let finishCycle!: () => void;
    const cycle = vi.fn(
      () =>
        new Promise<unknown>((resolve) => {
          finishCycle = () => {
            order.push('cycle done');
            resolve({ pull: { lastRev: 1 } });
          };
        }),
    );
    const scheduler = createSyncScheduler({
      cycle,
      rev: async () => ({ rev: 1, vaultId: 'v1' }),
      pulledRev: async () => 0,
      vaultId: 'v1',
      pending: async () => 0,
      isVisible: () => true,
      onVisible: () => () => {},
    });
    const realStop = scheduler.stop;
    let stopping: Promise<void> | null = null;
    scheduler.stop = vi.fn(async () => {
      order.push('stop');
      stopping = realStop();
      await stopping;
      order.push('stopped');
    });
    const controller = controllerFor(scheduler, order);
    render(<SyncSection controller={controller} now={() => NOW} />);

    fireEvent.click(screen.getByRole('button', { name: 'Sync now' }));
    await waitFor(() => expect(cycle).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Syncing…')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Lock this browser' }));
    fireEvent.click(await lockButton());
    await waitFor(() => expect(order).toEqual(['stop']));
    // The scheduler's stop is still waiting for the cycle, so the keys and the database stay.
    let stopSettled = false;
    void stopping!.then(() => {
      stopSettled = true;
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(stopSettled).toBe(false);
    expect(controller.keyStore.clear).not.toHaveBeenCalled();
    expect(controller.db.wipe).not.toHaveBeenCalled();

    act(() => finishCycle());
    await waitFor(() => expect(order).toEqual(['stop', 'cycle done', 'stopped', 'mark', 'clear', 'wipe', 'reload']));
    expect(cycle).toHaveBeenCalledTimes(1);
  });

  it('announces settled changes only, not every sync', () => {
    const scheduler = fakeScheduler({ state: 'idle', lastSyncAt: minutesAgo(1) });
    render(<SyncSection controller={controllerFor(scheduler)} now={() => NOW} />);
    const live = screen.getByRole('status');
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(live).toHaveTextContent(/^Synced$/);

    // Typing syncs every few seconds: the announcement does not change.
    act(() => scheduler.set({ state: 'syncing' }));
    expect(screen.getByText('Syncing…')).toBeInTheDocument();
    expect(live).toHaveTextContent(/^Synced$/);
    act(() => scheduler.set({ state: 'idle', lastSyncAt: minutesAgo(0), pending: 2 }));
    expect(live).toHaveTextContent(/^Synced$/);

    act(() => scheduler.set({ state: 'offline', error: 'Failed to fetch' }));
    expect(live).toHaveTextContent(/^Can't reach the server$/);
    act(() => scheduler.set({ state: 'syncing' }));
    expect(live).toHaveTextContent(/^Can't reach the server$/);
    act(() => scheduler.set({ state: 'error', error: 'Sync POST /api/push failed: 500' }));
    expect(live).toHaveTextContent('Sync failed: The server had a problem (500). Annoto keeps trying.');
    act(() => scheduler.set({ state: 'update-required' }));
    expect(live).toHaveTextContent(/^Update Annoto on this device$/);
  });

  it('announces a status that settled between the first render and the subscription', () => {
    const scheduler = fakeScheduler({ state: 'syncing' });
    // The cycle ends (offline) after the section first read the status and before it listens: that notice is missed.
    const subscribe = scheduler.subscribe.bind(scheduler);
    let missed = false;
    scheduler.subscribe = (cb) => {
      if (!missed) {
        missed = true;
        scheduler.set({ state: 'offline', error: 'Failed to fetch' });
      }
      return subscribe(cb);
    };
    render(<SyncSection controller={controllerFor(scheduler)} now={() => NOW} />);
    expect(screen.getByRole('status')).toHaveTextContent(/^Can't reach the server$/);
  });

  it('a failed wipe still reloads (the next start finishes the lock), a failed key clear stops and says so', async () => {
    const wipeFails = controllerFor(fakeScheduler({}));
    wipeFails.db.wipe = vi.fn(async () => {
      throw new Error('pool directory gone');
    });
    const { unmount } = render(<SyncSection controller={wipeFails} now={() => NOW} />);
    fireEvent.click(screen.getByRole('button', { name: 'Lock this browser' }));
    fireEvent.click(await lockButton());
    await waitFor(() => expect(wipeFails.reload).toHaveBeenCalledTimes(1));
    unmount();

    const clearFails = controllerFor(fakeScheduler({}));
    clearFails.keyStore.clear = vi.fn(async () => {
      throw new Error('IndexedDB blocked');
    });
    render(<SyncSection controller={clearFails} now={() => NOW} />);
    fireEvent.click(screen.getByRole('button', { name: 'Lock this browser' }));
    fireEvent.click(await lockButton());
    expect(await screen.findByText(/Couldn't lock this browser: IndexedDB blocked\. Sync goes on\./)).toBeInTheDocument();
    expect(clearFails.db.wipe).not.toHaveBeenCalled();
    expect(clearFails.reload).not.toHaveBeenCalled();
    // The scheduler was stopped for the lock; it starts again, so this browser keeps syncing.
    expect(clearFails.scheduler.stop).toHaveBeenCalledTimes(1);
    expect(clearFails.scheduler.start).toHaveBeenCalledTimes(1);
  });
});
