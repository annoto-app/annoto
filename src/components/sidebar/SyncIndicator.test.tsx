import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { SyncLine, footLabel, SLOW_SYNC_MS } from './SyncIndicator';
import type { SyncScheduler, SyncStatus } from '../../lib/sync/scheduler';

const at = (patch: Partial<SyncStatus>): SyncStatus => ({ state: 'idle', lastSyncAt: null, pending: 0, error: null, ...patch });

function schedulerAt(first: SyncStatus) {
  let current = first;
  const listeners = new Set<(s: SyncStatus) => void>();
  const scheduler: SyncScheduler = {
    start: () => {}, stop: async () => {}, notifyWrite: () => {}, syncNow: async () => {},
    status: () => current,
    subscribe: (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
  const set = (s: SyncStatus) => act(() => {
    current = s;
    for (const l of listeners) l(s);
  });
  return { scheduler, set };
}

afterEach(() => vi.useRealTimers());

describe('sidebar sync line', () => {
  it('says synced, offline with what waits, failed, or stopped', () => {
    expect(footLabel(at({ lastSyncAt: '2026-11-27T10:00:00Z' }))).toMatchObject({ label: 'Synced', tone: 'ok' });
    expect(footLabel(at({}))).toMatchObject({ label: 'Not synced yet' });
    expect(footLabel(at({ state: 'offline', pending: 3 }))).toMatchObject({ label: 'Offline · 3 waiting', tone: 'idle' });
    expect(footLabel(at({ state: 'offline' }))).toMatchObject({ label: 'Offline' });
    expect(footLabel(at({ state: 'error', error: 'boom' }))).toMatchObject({ label: 'Sync failed', tone: 'todo' });
    expect(footLabel(at({ state: 'vault-changed' }))).toMatchObject({ label: 'Sync stopped', tone: 'todo' });
  });

  it('a short cycle does not flash "Syncing"; a long one shows it', () => {
    vi.useFakeTimers();
    const { scheduler, set } = schedulerAt(at({ lastSyncAt: '2026-11-27T10:00:00Z' }));
    render(<SyncLine scheduler={scheduler} onOpen={() => {}} />);
    expect(screen.getByRole('button')).toHaveTextContent('Synced');

    set(at({ state: 'syncing', lastSyncAt: '2026-11-27T10:00:00Z' }));
    expect(screen.getByRole('button')).toHaveTextContent('Synced');
    act(() => void vi.advanceTimersByTime(SLOW_SYNC_MS));
    expect(screen.getByRole('button')).toHaveTextContent('Syncing…');

    set(at({ state: 'idle', lastSyncAt: '2026-11-27T10:01:00Z' }));
    expect(screen.getByRole('button')).toHaveTextContent('Synced');
  });

  it('opens Settings › Sync', () => {
    const onOpen = vi.fn();
    render(<SyncLine scheduler={schedulerAt(at({ state: 'offline', pending: 1 })).scheduler} onOpen={onOpen} />);
    fireEvent.click(screen.getByRole('button', { name: /Offline · 1 waiting/ }));
    expect(onOpen).toHaveBeenCalled();
  });
});
