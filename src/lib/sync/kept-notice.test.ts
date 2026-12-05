// @vitest-environment node
// An edit that keeps an object another device deleted (update wins, spec §9.3) leaves a notice over it on every
// device (sync_conflicts kind 'kept'), so the one who deleted it sees why it is back.
import { describe, expect, it } from 'vitest';
import { createTestClient } from '../db/testClient';
import { runMigrations } from '../db/migrations';
import { createRepos, type Repos } from '../db/index';
import type { SqlClient } from '../db/SqlClient';
import { createVaultKeys } from './crypto';
import { createSyncEngine, type SyncEngine } from './engine';
import { createMemoryTransport } from './memoryTransport';
import { keptNoticeId } from './resolve';

const CHEAP_KDF = { alg: 'argon2id', memoryKiB: 1024, iterations: 1, parallelism: 1 } as const;
const PAGE = 'builtin-type-page';

interface Device { db: SqlClient; repos: Repos; engine: SyncEngine }

async function setup(...ids: string[]): Promise<Device[]> {
  const { keys, keyring } = await createVaultKeys('correct horse battery staple', CHEAP_KDF);
  const transport = createMemoryTransport();
  await transport.putVault(keyring);
  return Promise.all(
    ids.map(async (deviceId) => {
      const db = createTestClient();
      await runMigrations(db);
      return { db, repos: createRepos(db), engine: createSyncEngine({ db, transport, keys, deviceId, blobs: true }) };
    }),
  );
}

async function converge(...devices: Device[]): Promise<void> {
  for (let i = 0; i < 3; i++) for (const d of devices) await d.engine.cycle();
  for (const d of devices) expect((await d.engine.push()).pushed).toBe(0);
}

const doc = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
/** The notices on `d`, with the device each names as the one that deleted the object. */
const notices = async (d: Device) =>
  (await d.db.select<{ id: string; kind: string; payload: string }>("SELECT id, kind, payload FROM sync_conflicts WHERE kind = 'kept'")).map(
    (n) => ({ id: n.id, kind: n.kind, deletedOn: (JSON.parse(n.payload) as { deletedOn?: string }).deletedOn }),
  );

async function harbor(a: Device, ...others: Device[]): Promise<string> {
  const note = await a.repos.objects.create({ id: 'harbor', typeId: PAGE, title: 'Harbor' });
  await a.repos.objectDocs.save(note.id, doc('Pier 4 at nine'));
  await converge(a, ...others);
  return note.id;
}

describe('the notice over an object an edit kept after a delete', () => {
  it.each([
    ['the delete syncs first', (a: Device, b: Device) => [a, b]],
    ['the edit syncs first', (a: Device, b: Device) => [b, a]],
  ])('is written once, names the device that deleted it, and reaches every device (%s)', async (_, order) => {
    const [a, b] = await setup('mac', 'phone');
    const id = await harbor(a, b);

    await a.repos.objects.delete(id);
    await b.repos.objectDocs.save(id, doc('Moved to pier 6'));
    for (const d of order(a, b)) await d.engine.cycle();
    await converge(a, b);

    for (const d of [a, b]) {
      expect(await d.repos.objects.findById(id)).not.toBeNull();
      expect(await notices(d)).toEqual([{ id: keptNoticeId(id), kind: 'kept', deletedOn: 'mac' }]);
      expect(await d.repos.conflicts.forObjects()).toEqual([expect.objectContaining({ objectId: id, kind: 'kept' })]);
    }
  });

  it('a move to the Trash that an edit undoes leaves the notice, and no entry in the Trash list', async () => {
    const [a, b] = await setup('mac', 'phone');
    const id = await harbor(a, b);

    await a.repos.trash.moveToTrash(id);
    await b.repos.objectDocs.save(id, doc('Moved to pier 6'));
    await converge(a, b);

    for (const d of [a, b]) {
      expect(await d.repos.trash.list()).toEqual([]);
      expect(await notices(d)).toEqual([{ id: keptNoticeId(id), kind: 'kept', deletedOn: 'mac' }]);
    }
  });

  it('a property edit keeps it too, with the notice', async () => {
    const [a, b] = await setup('mac', 'phone');
    const id = await harbor(a, b);

    await a.repos.objects.delete(id);
    await b.repos.objects.update(id, { title: 'Harbor launch' });
    await converge(a, b);

    for (const d of [a, b]) {
      expect((await d.repos.objects.findById(id))?.title).toBe('Harbor launch');
      expect(await notices(d)).toEqual([{ id: keptNoticeId(id), kind: 'kept', deletedOn: 'mac' }]);
    }
  });

  it('two devices that keep it at once leave one notice', async () => {
    const [a, b, c] = await setup('mac', 'phone', 'tablet');
    const id = await harbor(a, b, c);

    await a.repos.objects.delete(id);
    await b.repos.objectDocs.save(id, doc('Moved to pier 6'));
    await c.repos.objects.update(id, { title: 'Harbor launch' });
    await converge(a, b, c);

    for (const d of [a, b, c]) {
      expect(await notices(d)).toHaveLength(1);
      expect((await notices(d))[0].id).toBe(keptNoticeId(id));
    }
  });

  it('Done removes it on every device, and a later keep brings a new one', async () => {
    const [a, b] = await setup('mac', 'phone');
    const id = await harbor(a, b);
    await a.repos.objects.delete(id);
    await b.repos.objectDocs.save(id, doc('Moved to pier 6'));
    await converge(a, b);

    await a.repos.conflicts.remove(keptNoticeId(id));
    await converge(a, b);
    for (const d of [a, b]) expect(await notices(d)).toEqual([]);

    await b.repos.objects.delete(id);
    await a.repos.objectDocs.save(id, doc('Back at pier 4'));
    await converge(a, b);
    for (const d of [a, b]) expect(await notices(d)).toEqual([{ id: keptNoticeId(id), kind: 'kept', deletedOn: 'phone' }]);
  });

  it('a delete with no edit against it, and an object made again after its delete synced, leave no notice', async () => {
    const [a, b] = await setup('mac', 'phone');
    const id = await harbor(a, b);

    await a.repos.objects.delete(id);
    await converge(a, b);
    expect(await b.repos.objects.findById(id)).toBeNull();
    // The same id back after the delete synced, as a restore from the Trash makes it.
    await b.repos.objects.create({ id, typeId: PAGE, title: 'Harbor' });
    await converge(a, b);

    for (const d of [a, b]) {
      expect(await d.repos.objects.findById(id)).not.toBeNull();
      expect(await notices(d)).toEqual([]);
    }
  });
});
