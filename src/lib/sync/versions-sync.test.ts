// @vitest-environment node
// Version history and sync (lib/db/VersionRepo.ts): a merge or another device's edit never takes this device's
// version of a note away for good.
import { afterEach, describe, expect, it } from 'vitest';
import { createTestClient } from '../db/testClient';
import { runMigrations } from '../db/migrations';
import type { SqlClient } from '../db/SqlClient';
import { VERSION_IDLE_MS, createVersionRepo } from '../db/VersionRepo';
import type { ProseMirrorJSON } from '../../types/domain';
import { createVaultKeys } from './crypto';
import { TEST_VAULTS, closeTestVaults } from './testVaults';
import { createSyncEngine, type SyncEngine } from './engine';

const CHEAP_KDF = { alg: 'argon2id', memoryKiB: 1024, iterations: 1, parallelism: 1 } as const;
const p = (text: string): ProseMirrorJSON => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const doc = (...lines: string[]): string => JSON.stringify({ type: 'doc', content: lines.map(p) });
const ago = (ms: number): string => new Date(Date.now() - ms).toISOString();

interface Device { db: SqlClient; engine: SyncEngine }

async function setup(): Promise<{ a: Device; b: Device }> {
  const { keys, keyring } = await createVaultKeys('correct horse battery staple', CHEAP_KDF);
  const transport = await TEST_VAULTS[0].open(); // the memory transport: these tests are about this device's side
  await transport.putVault(keyring);
  const device = async (deviceId: string): Promise<Device> => {
    const db = createTestClient();
    await runMigrations(db);
    return { db, engine: createSyncEngine({ db, transport, keys, deviceId, blobs: true }) };
  };
  return { a: await device('mac'), b: await device('phone') };
}

async function createNote(db: SqlClient, id: string, body: string, at: string): Promise<void> {
  await db.execute("INSERT INTO objects(id, type_id, title, created_at, updated_at) VALUES (?, 'builtin-type-page', 'Shared', ?, ?)", [id, at, at]);
  await db.execute('INSERT INTO object_docs(object_id, doc, updated_at) VALUES (?, ?, ?)', [id, body, at]);
}
const editDoc = (db: SqlClient, id: string, body: string, at: string) =>
  db.execute('UPDATE object_docs SET doc = ?, updated_at = ? WHERE object_id = ?', [body, at, id]);

async function versionsOf(db: SqlClient, id: string) {
  const repo = createVersionRepo(db);
  return Promise.all((await repo.list(id)).map(async (v) => ({ reason: v.reason, device: v.device, doc: await repo.text(v.id) })));
}

describe('version history under sync', () => {
  afterEach(closeTestVaults);

  it('keeps the note as it stood here before a stale push merges the other device\'s edit into it', async () => {
    const { a, b } = await setup();
    await createNote(a.db, 'o1', doc('draft'), ago(60_000));
    await a.engine.cycle();
    await b.engine.cycle();
    await editDoc(a.db, 'o1', doc('draft', 'from the mac'), ago(2000));
    await editDoc(b.db, 'o1', doc('from the phone', 'draft'), ago(1000));
    await a.engine.cycle();

    expect((await b.engine.cycle()).push).toMatchObject({ merged: 1, conflicts: 0 });
    expect(await versionsOf(b.db, 'o1')).toEqual([{ reason: 'merge', device: '', doc: doc('from the phone', 'draft') }]);
  });

  it('keeps a pulled doc that stood still before the next pull replaces it, naming the device that wrote it', async () => {
    const { a, b } = await setup();
    await createNote(a.db, 'o1', doc('monday plan'), ago(2 * VERSION_IDLE_MS));
    await a.engine.cycle();
    await b.engine.cycle(); // the phone has the mac's doc, unchanged since
    await editDoc(a.db, 'o1', doc('tuesday plan'), ago(1000));
    await a.engine.cycle();
    await b.engine.cycle();

    expect(await versionsOf(b.db, 'o1')).toEqual([{ reason: 'edit', device: 'mac', doc: doc('monday plan') }]);
  });

  it('keeps nothing for a pulled doc the other device is still typing in', async () => {
    const { a, b } = await setup();
    await createNote(a.db, 'o1', doc('a'), ago(1000));
    await a.engine.cycle();
    await b.engine.cycle();
    await editDoc(a.db, 'o1', doc('ab'), ago(500));
    await a.engine.cycle();
    await b.engine.cycle();

    expect(await versionsOf(b.db, 'o1')).toEqual([]);
  });
});
