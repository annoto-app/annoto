import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MacSyncSection } from './MacSyncSection';
import type { DesktopSync, SyncConfigBridge } from '../../lib/sync/desktopSync';
import type { SyncScheduler, SyncStatus } from '../../lib/sync/scheduler';

const STATUS: SyncStatus = { state: 'idle', lastSyncAt: null, pending: 2, error: null };

function running() {
  const order: string[] = [];
  const scheduler: SyncScheduler = {
    start: () => void order.push('start'),
    stop: async () => void order.push('stop'),
    notifyWrite: () => {},
    pause: async () => {},
    syncNow: async () => {},
    status: () => STATUS,
    subscribe: () => () => {},
  };
  const desktop = {
    running: { scheduler, pending: async () => 2, changePassphrase: vi.fn(async () => {}) },
    deps: { db: {}, transport: {}, configured: async () => true, keyStore: { clear: async () => void order.push('keys') } },
    start: vi.fn(async () => true),
    stopped: vi.fn(() => void order.push('stopped')),
  } as unknown as DesktopSync;
  const config: SyncConfigBridge = { get: async () => ({ url: 'https://x' }), connect: vi.fn(), clear: async () => void order.push('login') };
  const reload = vi.fn(() => void order.push('reload'));
  return { order, desktop, config, reload };
}

describe('Settings › Sync on the Mac, once it syncs', () => {
  it('shows the server, the status, the passphrase change, and Disconnect', async () => {
    const f = running();
    render(<MacSyncSection desktop={f.desktop} config={f.config} reload={f.reload} />);
    expect(await screen.findByText('https://x')).toBeInTheDocument();
    expect(screen.getByText('2 changes waiting')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Change passphrase' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Disconnect this computer' })).toBeInTheDocument();
  });

  it('Disconnect asks in the page, says what stays, then stops sync, clears keys and login; no restart', async () => {
    const f = running();
    render(<MacSyncSection desktop={f.desktop} config={f.config} reload={f.reload} />);
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect this computer' }));
    expect(await screen.findByText(/2 changes not synced yet stay here/)).toBeInTheDocument();
    expect(f.order).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    await waitFor(() => expect(f.order).toEqual(['stop', 'keys', 'login', 'stopped']));
    expect(f.reload).not.toHaveBeenCalled();
  });

  it('says where the copy taken before sync started is', async () => {
    const f = running();
    const path = '/Users/me/Library/Application Support/annoto-before-sync-2026-11-28T09-55-07.db';
    f.desktop.deps.db = { select: async <T,>() => [{ value: path }] as T[], execute: async () => {} };
    render(<MacSyncSection desktop={f.desktop} config={f.config} reload={f.reload} />);
    expect(await screen.findByText(path)).toBeInTheDocument();
    expect(screen.getByText('Copy from before sync')).toBeInTheDocument();
    expect(screen.getByText(/The notes as they were when sync started, at/)).toBeInTheDocument();
  });

  it('the copy taken before sync can be deleted, after a question in the page', async () => {
    const f = running();
    const path = '/Users/me/Library/Application Support/annoto-before-sync-2026-11-28T09-55-07.db';
    const executed: unknown[][] = [];
    f.desktop.deps.db = { select: async <T,>() => [{ value: path }] as T[], execute: async (sql: string, params?: unknown[]) => void executed.push([sql, params]) };
    const deleteBackups = vi.fn(async () => 1);
    render(<MacSyncSection desktop={f.desktop} config={f.config} reload={f.reload} deleteBackups={deleteBackups} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Delete this copy' }));
    expect(screen.getByText(/It still holds the notes, recordings and images from before sync started/)).toBeInTheDocument();
    expect(deleteBackups).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(screen.queryByText(path)).toBeNull());
    expect(deleteBackups).toHaveBeenCalledTimes(1);
    expect(executed).toContainEqual(['DELETE FROM sync_meta WHERE key = ?', ['backup_path']]);
  });

  it('a copy that cannot be deleted says why and stays listed', async () => {
    const f = running();
    const path = '/Users/me/Library/Application Support/annoto-before-sync-2026-11-28T09-55-07.db';
    f.desktop.deps.db = { select: async <T,>() => [{ value: path }] as T[], execute: async () => {} };
    const deleteBackups = vi.fn(async () => { throw new Error('Permission denied'); });
    render(<MacSyncSection desktop={f.desktop} config={f.config} reload={f.reload} deleteBackups={deleteBackups} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Delete this copy' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't delete the copy: Permission denied.");
    expect(screen.getByText(path)).toBeInTheDocument();
  });

  it('Cancel leaves everything as it was', () => {
    const f = running();
    render(<MacSyncSection desktop={f.desktop} config={f.config} reload={f.reload} />);
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect this computer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', { name: 'Disconnect this computer' })).toBeInTheDocument();
    expect(f.order).toEqual([]);
  });
});
