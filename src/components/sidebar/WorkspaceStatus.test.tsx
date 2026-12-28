import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { createStore } from 'zustand/vanilla';
import { SLOW_SYNC_MS, WorkspaceStatus } from './WorkspaceStatus';
import type { LiveDesktopSync } from '../../lib/sync/desktopSync';
import type { SyncController } from '../../lib/sync/lock';
import type { SyncScheduler, SyncStatus } from '../../lib/sync/scheduler';
import { SyncProvider } from '../../stores/SyncContext';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import type { WorkspaceStore } from '../../stores/useWorkspaceStore';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/api/core', () => ({ invoke, isTauri: () => false }));

const NOW = new Date('2026-12-27T12:00:00Z');
const at = (patch: Partial<SyncStatus>): SyncStatus => ({ state: 'idle', lastSyncAt: null, pending: 0, error: null, ...patch });
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000).toISOString();

function schedulerAt(first: SyncStatus) {
  let current = first;
  const listeners = new Set<(s: SyncStatus) => void>();
  const scheduler = {
    start: vi.fn(), stop: vi.fn(async () => {}), pause: vi.fn(async () => {}), notifyWrite: vi.fn(), syncNow: vi.fn(async () => {}),
    status: () => current,
    subscribe: (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  } satisfies SyncScheduler;
  const set = (s: SyncStatus) => act(() => {
    current = s;
    for (const l of listeners) l(s);
  });
  return { scheduler, set };
}

/** The line and what it opens, with sync at `first` on the web or the desktop; no `first`: a desktop without sync. */
function show(first?: SyncStatus, build: 'web' | 'desktop' = 'web') {
  vi.useFakeTimers({ now: NOW });
  const { scheduler, set } = schedulerAt(first ?? at({}));
  const running = { scheduler, deviceId: 'a1b2c3d4-e5f6', pending: async () => 0, changePassphrase: async () => {} };
  const desktop = { running: first ? running : null } as ReturnType<LiveDesktopSync['get']>;
  const store = createStore(() => ({ importing: false }));
  const onSettings = vi.fn();
  render(
    <SyncProvider
      controller={first && build === 'web' ? (running as unknown as SyncController) : null}
      desktop={{ get: () => desktop, subscribe: () => () => {} }}
    >
      <WorkspaceProvider store={store as unknown as WorkspaceStore}><WorkspaceStatus onSettings={onSettings} /></WorkspaceProvider>
    </SyncProvider>,
  );
  return { scheduler, set, onSettings, setImporting: (importing: boolean) => act(() => store.setState({ importing })) };
}

const line = () => screen.getByRole('button', { name: /^Annoto, / });
const open = () => {
  fireEvent.click(line());
  return within(screen.getByRole('dialog', { name: 'Sync' }));
};
/** A detail by its name. */
const detail = (name: string) => screen.queryByText(name, { selector: 'dt' })?.nextElementSibling?.textContent ?? null;
function noNetwork() {
  const spy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  return () => {
    spy.mockRestore();
    act(() => void window.dispatchEvent(new Event('online')));
  };
}

afterEach(() => {
  vi.useRealTimers();
  invoke.mockReset();
});

describe('the line under the logo', () => {
  it('says the notes are on this computer when sync is off, and claims no sync state', () => {
    show();
    expect(line()).toHaveAccessibleName('Annoto, On this computer');
    expect(document.querySelector('.sync-dot')).toBeNull();
  });

  it('keeps "Synced · 2 min ago" up to date without a new sync', () => {
    show(at({ lastSyncAt: minutesAgo(2) }));
    expect(line()).toHaveAccessibleName('Annoto, Synced · 2 min ago');
    act(() => void vi.advanceTimersByTime(60_000));
    expect(line()).toHaveAccessibleName('Annoto, Synced · 3 min ago');
  });

  it('runs no clock in a state that shows no time', () => {
    show(at({ state: 'paused' }));
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a short cycle does not flash "Syncing"; a long one shows it', () => {
    const { set } = show(at({ lastSyncAt: minutesAgo(0) }));
    set(at({ state: 'syncing', lastSyncAt: minutesAgo(0) }));
    expect(line()).toHaveTextContent('Synced');
    act(() => void vi.advanceTimersByTime(SLOW_SYNC_MS));
    expect(line()).toHaveTextContent('Syncing…');
    set(at({ lastSyncAt: minutesAgo(0) }));
    expect(line()).toHaveTextContent('Synced');
  });

  it('after trouble a cycle shows at once: Sync now is seen to do something', () => {
    const { set } = show(at({ state: 'error', error: 'boom' }));
    set(at({ state: 'syncing', error: 'boom' }));
    expect(line()).toHaveTextContent('Syncing…');
  });

  it("tells no network from a server that doesn't answer, with the reason on hover and to screen readers", () => {
    show(at({ state: 'offline', error: 'Failed to fetch' }));
    expect(line()).toHaveTextContent("Can't reach the server");
    expect(line().dataset.tooltip).toMatch(/The server gave no answer/);
    expect(line()).toHaveAttribute('aria-description', line().dataset.tooltip);

    const back = noNetwork();
    act(() => void window.dispatchEvent(new Event('offline')));
    expect(line()).toHaveAccessibleName('Annoto, Offline · changes saved here');
    back();
    expect(line()).toHaveTextContent("Can't reach the server");
  });

  it('an import that goes on after Settings is left shows, unless sync needs the person', () => {
    const { set, setImporting } = show(at({ lastSyncAt: minutesAgo(1) }));
    setImporting(true);
    expect(line()).toHaveTextContent('Importing notes…');
    set(at({ state: 'update-required' }));
    expect(line()).toHaveTextContent('Update Annoto to sync');
    set(at({ lastSyncAt: minutesAgo(1) }));
    setImporting(false);
    expect(line()).toHaveTextContent('Synced');
  });
});

describe('the details behind it', () => {
  it('without sync: where the notes are, and the way to Settings › Sync', () => {
    const { onSettings } = show();
    const details = open();
    expect(details.getByText(/Your notes are only here/)).toBeInTheDocument();
    expect(details.queryByRole('button', { name: 'Pause' })).toBeNull();
    fireEvent.click(details.getByRole('button', { name: 'Set up sync' }));
    expect(onSettings).toHaveBeenCalledOnce();
    expect(invoke).not.toHaveBeenCalled();
  });

  it('in a browser: its server, this browser by the letters other devices call it by, the last sync, what waits', () => {
    const { scheduler } = show(at({ lastSyncAt: minutesAgo(2), pending: 3 }));
    const details = open();
    expect(detail('Server')).toBe(location.host);
    expect(detail('This device')).toBe('This browser (a1b2c3)');
    expect(detail('Last sync')).toMatch(/\d.58/);
    expect(detail('Waiting')).toBe('3 changes');
    expect(detail('Last error')).toBeNull();
    fireEvent.click(details.getByRole('button', { name: 'Sync now' }));
    expect(scheduler.syncNow).toHaveBeenCalledOnce();
  });

  it('on the desktop: the saved server is read when the details open, not at the start', async () => {
    invoke.mockResolvedValue({ url: 'https://notes.example.org' });
    show(at({ lastSyncAt: minutesAgo(2) }), 'desktop');
    expect(invoke).not.toHaveBeenCalled();
    open();
    await act(async () => {});
    expect(invoke).toHaveBeenCalledWith('sync_config_get');
    expect(detail('Server')).toBe('notes.example.org');
    expect(detail('This device')).toBe('This computer (a1b2c3)');
  });

  it('says the last error once, also while the next try runs; without a network it does not blame the server', () => {
    const { set } = show(at({ state: 'error', error: 'Sync GET /api/rev failed: 401 Sign in' }));
    const details = open();
    expect(details.getAllByText('The server refused the password (401).')).toHaveLength(1);
    expect(detail('Last error')).toBeNull(); // it is the panel's first line
    expect(detail('Last sync')).toBe('Not since Annoto opened');
    set(at({ state: 'syncing', error: 'Sync GET /api/rev failed: 401 Sign in' }));
    expect(detail('Last error')).toBe('The server refused the password (401).');

    const back = noNetwork();
    set(at({ state: 'offline', error: 'Failed to fetch', pending: 1 }));
    expect(detail('Last error')).toBeNull();
    expect(details.getByText("Changes are saved here and sync when you're back online.")).toBeInTheDocument();
    back();
  });

  it('Pause becomes Resume in the same place', () => {
    const { scheduler, set } = show(at({ lastSyncAt: minutesAgo(1) }));
    const details = open();
    const pause = details.getByRole('button', { name: 'Pause' });
    fireEvent.click(pause);
    expect(scheduler.pause).toHaveBeenCalledOnce();
    set(at({ state: 'paused', lastSyncAt: minutesAgo(1) }));
    expect(details.queryByRole('button', { name: 'Sync now' })).toBeNull();
    const resume = details.getByRole('button', { name: 'Resume' });
    expect(resume).toBe(pause); // the focus stays on it
    fireEvent.click(resume);
    expect(scheduler.start).toHaveBeenCalledOnce();
  });

  it.each(['update-required', 'vault-changed', 'vault-missing', 'vault-behind'] as const)('%s: only the way to Settings › Sync is left', (state) => {
    const { onSettings } = show(at({ state, error: 'internal words' }));
    const details = open();
    expect(details.queryByText('internal words')).toBeNull();
    expect(details.getAllByRole('button')).toHaveLength(1);
    fireEvent.click(details.getByRole('button', { name: 'Sync settings' }));
    expect(onSettings).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog', { name: 'Sync' })).toBeNull();
  });

  it('the keyboard: the focus goes in, Esc closes it and gives the focus back, a second press closes it too', () => {
    show(at({ lastSyncAt: minutesAgo(1) }));
    open();
    const dialog = screen.getByRole('dialog', { name: 'Sync' });
    expect(line()).toHaveAttribute('aria-expanded', 'true');
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Sync' })).toBeNull();
    expect(line()).toHaveFocus();
    fireEvent.click(line());
    fireEvent.click(line());
    expect(screen.queryByRole('dialog', { name: 'Sync' })).toBeNull();
  });

  it('names the work that runs beside the sync state', () => {
    const { setImporting } = show(at({ lastSyncAt: minutesAgo(1) }));
    setImporting(true);
    const details = open();
    expect(details.getByRole('status')).toHaveTextContent('Synced');
    expect(detail('Now')).toBe('Importing notes…');
  });
});
