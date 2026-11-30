// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTestClient } from '../db/testClient';
import { runMigrations } from '../db/migrations';
import { createRepos } from '../db/index';
import { dailyObjectId } from '../db/ids';
import type { SqlClient } from '../db/SqlClient';
import type { ProseMirrorJSON } from '../../types/domain';
import { WrongSecretError } from './crypto';
import { createSyncEngine } from './engine';
import { createMemoryKeyStore, type KeyStore } from './keyStore';
import type { MemoryTransport } from './memoryTransport';
import { closeTestVaults, TEST_VAULTS } from './testVaults';
import { countPending } from './pending';
import { getMeta } from './rows';
import { createSyncVault } from './vault';
import { desktopSetup, MacHasNotesError } from './desktopSetup';
import { BACKUP_KEY, BackupError } from './backup';
import { desktopSyncVault } from './desktopSync';
import { JOINED_KEY, VAULT_KEY } from './webBoot';

const KDF = { alg: 'argon2id', memoryKiB: 1024, iterations: 1, parallelism: 1 } as const;
const PASSPHRASE = 'a long vault passphrase';
const doc = (text: string): ProseMirrorJSON => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

/** Another device that created the vault with one note in it. */
/** The server under test: in memory, or the real one over HTTP (spec §15). */
let openTransport: () => Promise<MemoryTransport>;

async function serverWithVault(): Promise<MemoryTransport> {
  const transport = await openTransport();
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const note = await repos.objects.create({ typeId: pageTypeId, title: 'From the phone' });
  await repos.objectDocs.save(note.id, doc('Written elsewhere'));
  const { keys } = await createSyncVault(db, transport, PASSPHRASE, KDF);
  await createSyncEngine({ db, transport, keys, deviceId: 'phone', blobs: true }).cycle();
  return transport;
}

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** On disk, so there is a file to back up; in memory otherwise. */
async function freshMac(onDisk = false): Promise<SqlClient> {
  let path: string | undefined;
  if (onDisk) {
    const dir = mkdtempSync(join(tmpdir(), 'annoto-mac-'));
    dirs.push(dir);
    path = join(dir, 'annoto.db');
  }
  const db = createTestClient(path);
  await runMigrations(db);
  return db;
}

/** A database whose VACUUM INTO fails, as on a full disk. */
const failingBackup = (db: SqlClient): SqlClient => ({
  ...db,
  execute: (sql, params) => (sql.startsWith('VACUUM') ? Promise.reject(new Error('disk full')) : db.execute(sql, params)),
});

async function macWithNote(onDisk = false): Promise<SqlClient> {
  const db = await freshMac(onDisk);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const note = await repos.objects.create({ typeId: pageTypeId, title: 'Mac note' });
  await repos.objectDocs.save(note.id, doc('Only on the Mac'));
  return db;
}

const titles = async (db: SqlClient) => (await db.select<{ title: string }>('SELECT title FROM objects ORDER BY title')).map((r) => r.title);

function setup(db: SqlClient, transport: MemoryTransport, keyStore: KeyStore = createMemoryKeyStore()) {
  return { keyStore, mac: desktopSetup({ db, transport, keyStore, configured: async () => true }, KDF) };
}

describe.each(TEST_VAULTS)('Mac sync setup ($name)', (kind) => {
  beforeEach(() => {
    openTransport = kind.open;
  });
  afterEach(closeTestVaults);

  describe('Mac sync setup: what the Mac may do', () => {
    it('a server with no vault: create', async () => {
      expect(await setup(await macWithNote(), await openTransport()).mac.step()).toBe('create');
    });

    it('a vault on the server and no notes on the Mac: join; an empty daily does not count as a note', async () => {
      const transport = await serverWithVault();
      const db = await freshMac();
      const daily = (await createRepos(db).objectTypes.findAll()).find((t) => t.name === 'Daily Note')!.id;
      await createRepos(db).objects.create({ id: dailyObjectId('2026-11-27'), typeId: daily, title: '2026-11-27' });
      expect(await setup(db, transport).mac.step()).toBe('join');
    });

    it('a vault on the server and notes on the Mac that never joined it: refused', async () => {
      expect(await setup(await macWithNote(), await serverWithVault()).mac.step()).toBe('refused');
    });
  });

  describe('Mac sync setup: create', () => {
    it('puts the vault on the server, marks every note for the first push, then saves the keys', async () => {
      const db = await macWithNote();
      const transport = await openTransport();
      const { mac, keyStore } = setup(db, transport);
      const { pending } = await mac.prepare(PASSPHRASE);
      const stored = await mac.commit(pending);

      expect((await transport.getVault())?.vaultId).toBe(stored.vaultId);
      expect(await getMeta(db, VAULT_KEY)).toBe(stored.vaultId);
      expect(await getMeta(db, JOINED_KEY)).toBe('1');
      expect((await keyStore.load())?.vaultId).toBe(stored.vaultId);
      expect(await countPending(db)).toBeGreaterThan(0);
      expect(await desktopSyncVault({ db, transport, keyStore, configured: async () => true })).not.toBeNull();
    });

    it('saves a copy of the database first and remembers where', async () => {
      const db = await macWithNote(true);
      const { mac } = setup(db, await openTransport());
      await mac.commit((await mac.prepare(PASSPHRASE)).pending);

      const path = await getMeta(db, BACKUP_KEY);
      expect(path).toMatch(/annoto-before-sync-.+\.db$/);
      expect(existsSync(path!)).toBe(true);
      expect(await titles(createTestClient(path!))).toEqual(['Mac note']);
    });

    it('a copy that fails creates nothing', async () => {
      const transport = await openTransport();
      const { mac, keyStore } = setup(failingBackup(await macWithNote(true)), transport);
      await expect(mac.commit((await mac.prepare(PASSPHRASE)).pending)).rejects.toBeInstanceOf(BackupError);
      expect(await transport.getVault()).toBeNull();
      expect(await keyStore.load()).toBeNull();
    });
  });

  describe('Mac sync setup: join', () => {
    it('brings the vault to an empty Mac and marks it joined', async () => {
      const transport = await serverWithVault();
      const db = await freshMac();
      const { mac, keyStore } = setup(db, transport);
      const stored = await mac.join(PASSPHRASE);

      expect(await titles(db)).toContain('From the phone');
      expect(await getMeta(db, VAULT_KEY)).toBe(stored.vaultId);
      expect(await getMeta(db, JOINED_KEY)).toBe('1');
      expect(await countPending(db)).toBe(0);
      expect(await desktopSyncVault({ db, transport, keyStore, configured: async () => true })).not.toBeNull();
    });

    it('saves a copy of the database before emptying it, and remembers where', async () => {
      const transport = await serverWithVault();
      const db = await freshMac(true);
      await setup(db, transport).mac.join(PASSPHRASE);

      const path = await getMeta(db, BACKUP_KEY);
      expect(existsSync(path!)).toBe(true);
      expect(await titles(db)).toContain('From the phone');
    });

    it('a copy that fails empties nothing', async () => {
      const transport = await serverWithVault();
      const db = await freshMac(true);
      const types = (await db.select<{ n: number }>('SELECT count(*) AS n FROM object_types'))[0].n;
      const { mac, keyStore } = setup(failingBackup(db), transport);
      await expect(mac.join(PASSPHRASE)).rejects.toBeInstanceOf(BackupError);
      expect((await db.select<{ n: number }>('SELECT count(*) AS n FROM object_types'))[0].n).toBe(types);
      expect(await keyStore.load()).toBeNull();
    });

    it('is refused on a Mac with notes, touching nothing', async () => {
      const transport = await serverWithVault();
      const db = await macWithNote();
      const { mac, keyStore } = setup(db, transport);
      await expect(mac.join(PASSPHRASE)).rejects.toBeInstanceOf(MacHasNotesError);
      expect(await titles(db)).toEqual(['Mac note']);
      expect(await keyStore.load()).toBeNull();
    });

    it('a wrong passphrase stores nothing and empties nothing', async () => {
      const transport = await serverWithVault();
      const db = await freshMac();
      const types = (await db.select<{ n: number }>('SELECT count(*) AS n FROM object_types'))[0].n;
      const { mac, keyStore } = setup(db, transport);
      await expect(mac.join('not the passphrase at all')).rejects.toBeInstanceOf(WrongSecretError);
      expect(await keyStore.load()).toBeNull();
      expect((await db.select<{ n: number }>('SELECT count(*) AS n FROM object_types'))[0].n).toBe(types);
      expect(await getMeta(db, VAULT_KEY)).toBeNull();
    });
  });

  describe('erasing the server vault', () => {
    it('refused: erasing the vault this computer never joined lets it create one from its notes', async () => {
      const transport = await serverWithVault();
      const db = await macWithNote();
      const { mac } = setup(db, transport);
      expect(await mac.step()).toBe('refused');

      await mac.eraseServerVault();

      expect(await transport.getVault()).toBeNull();
      expect(await transport.rev()).toEqual({ rev: 0, vaultId: null });
      expect(await mac.step()).toBe('create');
      expect(await titles(db)).toEqual(['Mac note']);
    });

    it('never erases the vault this computer belongs to', async () => {
      const transport = await openTransport();
      const db = await macWithNote();
      const { mac } = setup(db, transport);
      const stored = await mac.commit((await mac.prepare(PASSPHRASE)).pending);

      await expect(mac.eraseServerVault()).rejects.toThrow('This computer belongs to the vault on the server');
      expect((await transport.getVault())?.vaultId).toBe(stored.vaultId);
    });
  });

  describe('Mac sync setup: reconnect', () => {
    it('a Mac that created the vault and lost its keys reconnects with the passphrase, keeping its bookkeeping', async () => {
      const db = await macWithNote();
      const transport = await openTransport();
      const { mac, keyStore } = setup(db, transport);
      const created = await mac.commit((await mac.prepare(PASSPHRASE)).pending);
      const { keys } = created;
      await createSyncEngine({ db, transport, keys, deviceId: created.deviceId, blobs: true }).cycle();
      const agreed = (await db.select<{ n: number }>('SELECT count(*) AS n FROM sync_rows'))[0].n;
      await keyStore.clear(); // Disconnect

      expect(await mac.step()).toBe('reconnect');
      await expect(mac.reconnect('not the passphrase at all')).rejects.toBeInstanceOf(WrongSecretError);
      const again = await mac.reconnect(PASSPHRASE);
      expect(again.vaultId).toBe(created.vaultId);
      expect((await db.select<{ n: number }>('SELECT count(*) AS n FROM sync_rows'))[0].n).toBe(agreed);
      expect(await desktopSyncVault({ db, transport, keyStore, configured: async () => true })).not.toBeNull();
    });

    it('finishes a join that was cut after the Mac was emptied', async () => {
      const transport = await serverWithVault();
      const db = await freshMac();
      const { mac } = setup(db, transport);
      await mac.join(PASSPHRASE);
      await db.execute('DELETE FROM sync_meta WHERE key = ?', [JOINED_KEY]); // as if the first pull was cut
      expect(await mac.step()).toBe('resume');
      await mac.reconnect(PASSPHRASE);
      expect(await getMeta(db, JOINED_KEY)).toBe('1');
      expect(await titles(db)).toContain('From the phone');
    });
  });
});
