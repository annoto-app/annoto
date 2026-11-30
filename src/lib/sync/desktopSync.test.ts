// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { createTestClient } from '../db/testClient';
import { runMigrations } from '../db/migrations';
import { createMemoryKeyStore, type StoredVault } from './keyStore';
import { createMemoryTransport } from './memoryTransport';
import { desktopSyncVault, disconnectMac, liveDesktopSync, type DesktopSyncDeps } from './desktopSync';
import type { RunningSync } from './webBoot';
import { KeysNotClearedError } from './lock';
import { markJoined } from './webBoot';

const stored = (vaultId: string): StoredVault => ({ vaultId, deviceId: 'mac', keys: {} as StoredVault['keys'] });

async function mac({ configured = true, keys = 'v1' as string | null, joined = 'v1' as string | null } = {}) {
  const db = createTestClient();
  await runMigrations(db);
  if (joined) await markJoined(db, joined);
  const keyStore = createMemoryKeyStore();
  if (keys) await keyStore.save(stored(keys));
  return desktopSyncVault({ db, keyStore, transport: createMemoryTransport(), configured: async () => configured });
}

describe('desktop sync start', () => {
  it('starts with a server login, keys, and a database that joined the vault those keys open', async () => {
    expect((await mac())?.stored.vaultId).toBe('v1');
  });

  it('does not start without a server login, without keys, or before this database joined', async () => {
    expect(await mac({ configured: false })).toBeNull();
    expect(await mac({ keys: null })).toBeNull();
    expect(await mac({ joined: null })).toBeNull();
  });

  it('does not start when the keys open another vault than the one this database joined', async () => {
    expect(await mac({ keys: 'v2' })).toBeNull();
  });

  it('a key store that fails to load counts as no keys (the Mac never wipes)', async () => {
    const db = createTestClient();
    await runMigrations(db);
    await markJoined(db, 'v1');
    const keyStore = { ...createMemoryKeyStore(), load: () => Promise.reject(new Error('IndexedDB unavailable')) };
    const warned: string[] = [];
    const vault = await desktopSyncVault(
      { db, keyStore, transport: createMemoryTransport(), configured: async () => true },
      (m) => warned.push(m),
    );
    expect(vault).toBeNull();
    expect(warned).toHaveLength(1);
  });
});

describe('disconnect this Mac', () => {
  function fakes(clearKeys: () => Promise<void> = async () => {}) {
    const order: string[] = [];
    const scheduler = {
      stop: vi.fn(async () => void order.push('stop')),
      start: vi.fn(() => void order.push('start')),
    };
    const keyStore = { clear: vi.fn(async () => { await clearKeys(); order.push('keys'); }) };
    const config = { clear: vi.fn(async () => void order.push('login')) };
    const stopped = vi.fn(() => void order.push('stopped'));
    return { order, scheduler, keyStore, config, stopped };
  }

  it('stops sync, then the keys go, then the server login, then the app runs on without sync; no restart', async () => {
    const f = fakes();
    await disconnectMac({ scheduler: f.scheduler }, f.keyStore, f.config, f.stopped);
    expect(f.order).toEqual(['stop', 'keys', 'login', 'stopped']);
  });

  it('a login that cannot be cleared still ends sync: without the keys it starts nothing', async () => {
    const f = fakes();
    f.config.clear.mockRejectedValueOnce(new Error('disk full'));
    const warned: string[] = [];
    await disconnectMac({ scheduler: f.scheduler }, f.keyStore, f.config, f.stopped, (m) => warned.push(m));
    expect(f.order).toEqual(['stop', 'keys', 'stopped']);
    expect(warned).toHaveLength(1);
  });

  it('keys that cannot be cleared: sync starts again and nothing else changes', async () => {
    const f = fakes(async () => {
      throw new Error('IndexedDB unavailable');
    });
    await expect(disconnectMac({ scheduler: f.scheduler }, f.keyStore, f.config, f.stopped)).rejects.toBeInstanceOf(KeysNotClearedError);
    expect(f.order).toEqual(['stop', 'start']);
  });
});

describe('sync started and stopped without a restart', () => {
  async function deps(ready: boolean): Promise<DesktopSyncDeps> {
    const db = createTestClient();
    await runMigrations(db);
    const keyStore = createMemoryKeyStore();
    if (ready) {
      await markJoined(db, 'v1');
      await keyStore.save(stored('v1'));
    }
    return { db, keyStore, transport: createMemoryTransport(), configured: async () => ready };
  }
  const RUNNING = { scheduler: {} } as RunningSync;

  it('starts sync on the vault Settings just set up, and tells its listeners', async () => {
    const launch = vi.fn((v: unknown) => (v ? RUNNING : null));
    const live = liveDesktopSync(await deps(true), launch, null);
    const heard = vi.fn();
    live.subscribe(heard);

    expect(await live.get().start()).toBe(true);
    expect(live.get().running).toBe(RUNNING);
    expect(launch).toHaveBeenCalledWith(expect.objectContaining({ stored: expect.objectContaining({ vaultId: 'v1' }) }));
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('starts nothing without a vault to open, and nothing twice', async () => {
    const launch = vi.fn(() => RUNNING);
    expect(await liveDesktopSync(await deps(false), launch, null).get().start()).toBe(false);
    expect(await liveDesktopSync(await deps(true), launch, RUNNING).get().start()).toBe(true);
    expect(launch).not.toHaveBeenCalled();
  });

  it('after Disconnect the app runs on without sync: the write hook is let go, listeners hear it', () => {
    const launch = vi.fn(() => null);
    const live = liveDesktopSync({} as DesktopSyncDeps, launch, RUNNING);
    const before = live.get();
    const heard = vi.fn();
    live.subscribe(heard);

    live.get().stopped();
    expect(launch).toHaveBeenCalledWith(null);
    expect(live.get().running).toBeNull();
    expect(before.running).toBe(RUNNING); // a new snapshot, the old one untouched
    expect(heard).toHaveBeenCalledTimes(1);
  });
});
