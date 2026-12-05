// @vitest-environment node
// The Trash across devices: two devices on one vault, each with the app's repos and the onApplied rebuild the app
// runs after a pull (webBoot.ts engineFor).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTestClient } from '../db/testClient';
import { runMigrations } from '../db/migrations';
import { createRepos, type Repos } from '../db/index';
import type { SqlClient } from '../db/SqlClient';
import { purgeExpiredTrash, TRASH_DAYS, type TrashSnapshot } from '../db/TrashRepo';
import { relinkRestored } from '../db/relinkRestored';
import { createVaultKeys } from './crypto';
import { createSyncEngine, type SyncEngine } from './engine';
import { rebuildDerived } from './derived';
import { SYNCED_COLUMNS_KEY } from './absorb';
import { getMeta, setMeta } from './rows';
import { createMemoryTransport } from './memoryTransport';

const CHEAP_KDF = { alg: 'argon2id', memoryKiB: 1024, iterations: 1, parallelism: 1 } as const;
const PAGE = 'builtin-type-page';
const DAY_MS = 24 * 60 * 60 * 1000;

interface Device {
  db: SqlClient;
  repos: Repos;
  engine: SyncEngine;
}

async function setup(): Promise<{ a: Device; b: Device }> {
  const { keys, keyring } = await createVaultKeys('correct horse battery staple', CHEAP_KDF);
  const transport = createMemoryTransport();
  await transport.putVault(keyring);
  const device = async (deviceId: string): Promise<Device> => {
    const db = createTestClient();
    await runMigrations(db);
    const repos = createRepos(db);
    const onApplied = (changes: Parameters<typeof rebuildDerived>[1]) => rebuildDerived(repos, changes, db);
    return { db, repos, engine: createSyncEngine({ db, transport, keys, deviceId, blobs: true, onApplied }) };
  };
  return { a: await device('mac'), b: await device('phone') };
}

async function converge(...devices: Device[]): Promise<void> {
  for (let i = 0; i < 3; i++) for (const d of devices) await d.engine.cycle();
  for (const d of devices) expect((await d.engine.push()).pushed).toBe(0);
}

const image = (attachmentId: string) => ({ type: 'image', attrs: { attachmentId } });
const paragraph = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const wikilink = (targetId: string) => ({ type: 'paragraph', content: [{ type: 'wikilink', attrs: { targetId, label: 'Harbor' } }] });

/** On A: "Harbor" with an image, a tag and a favorite's place, and "Pier notes" linking to it; synced to B. */
async function harbor(a: Device, b: Device) {
  const img = await a.repos.attachments.create({ name: 'map.png', mime: 'image/png', size: 4, data: 'AAEC' });
  const note = await a.repos.objects.create({ id: 'harbor', typeId: PAGE, title: 'Harbor' });
  await a.repos.objectDocs.save(note.id, { type: 'doc', content: [paragraph('Pier 4 at nine'), image(img)] });
  const tag = await a.repos.tags.findOrCreate('launch');
  await a.repos.tags.addTag(note.id, tag.id);
  await a.repos.objects.setFavoritePosition(note.id, 1.5);
  const pier = await a.repos.objects.create({ id: 'pier', typeId: PAGE, title: 'Pier notes' });
  await a.repos.objectDocs.save(pier.id, { type: 'doc', content: [wikilink(note.id)] });
  await a.repos.links.syncForObject(pier.id, [note.id]);
  await converge(a, b);
  return { img, note, tag };
}

/** What the store does: moves it to the Trash, then deletes the attachments no note or entry uses. */
async function trash(d: Device, id: string): Promise<void> {
  const media = await d.repos.attachments.usedBy(id);
  await d.repos.trash.moveToTrash(id);
  await d.repos.attachments.deleteUnused(media);
}

/** What the store does: restores it, then gives it back the links other notes had to it. */
async function restore(d: Device, id: string): Promise<void> {
  expect(await d.repos.trash.restore(id, PAGE)).toBe('restored');
  await relinkRestored(d.repos, id, await d.repos.objects.findAll(), await d.repos.objectTypes.findAll());
}

const backlinks = async (d: Device, id: string) => (await d.repos.links.findBacklinks(id)).map((l) => l.sourceObjectId);
const docText = async (d: Device, id: string) => JSON.stringify(await d.repos.objectDocs.get(id));

afterEach(() => {
  vi.useRealTimers();
});

describe('the Trash across devices', () => {
  it('a delete moves the object into the Trash on every device, and a restore on another brings it back everywhere', async () => {
    const { a, b } = await setup();
    const { img, note, tag } = await harbor(a, b);

    await trash(a, note.id);
    await converge(a, b);

    const [entry] = await a.repos.trash.list();
    expect(await b.repos.trash.list()).toEqual([entry]);
    expect(entry).toMatchObject({ id: note.id, title: 'Harbor' });
    expect(await b.repos.objects.findById(note.id)).toBeNull();
    // Its image stays on both, in use by the entry.
    for (const d of [a, b]) expect(await d.repos.attachments.get(img)).toMatchObject({ data: 'AAEC' });
    expect(await b.repos.attachments.findUnused()).toEqual([]);

    await restore(b, note.id);
    await converge(a, b);

    for (const d of [a, b]) {
      expect(await d.repos.trash.list()).toEqual([]);
      expect(await d.repos.objects.findById(note.id)).toMatchObject({ title: 'Harbor', favoritePosition: 1.5 });
      expect(await docText(d, note.id)).toContain('Pier 4 at nine');
      expect((await d.repos.tags.tagsForObject(note.id)).map((t) => t.id)).toEqual([tag.id]);
      expect(await d.repos.attachments.get(img)).toMatchObject({ data: 'AAEC' });
      // The link from "Pier notes" is back too, also where the restore came by sync.
      expect(await backlinks(d, note.id)).toEqual(['pier']);
    }
  });

  it('Empty trash on one device deletes for good on every device, its recordings included', async () => {
    const { a, b } = await setup();
    const { img, note } = await harbor(a, b);
    await trash(a, note.id);
    await converge(a, b);

    await b.repos.trash.purge((await b.repos.trash.list()).map((e) => e.id));
    await converge(a, b);

    for (const d of [a, b]) {
      expect(await d.repos.trash.list()).toEqual([]);
      expect(await d.db.select('SELECT object_id FROM trash')).toEqual([]);
      expect(await d.repos.attachments.get(img)).toBeNull();
      expect(await d.repos.trash.restore(note.id, PAGE)).toBe('missing');
    }
  });

  it(`an entry goes for good on every device ${TRASH_DAYS} days after the delete, whichever device starts first`, async () => {
    const { a, b } = await setup();
    const { img, note } = await harbor(a, b);
    await trash(a, note.id);
    await converge(a, b);
    const deletedAt = Date.parse((await a.repos.trash.list())[0].deletedAt);

    await purgeExpiredTrash(b.db, new Date(deletedAt + (TRASH_DAYS - 1) * DAY_MS));
    await converge(a, b);
    expect(await a.repos.trash.list()).toHaveLength(1); // the days run from A's delete, not from B's copy

    await purgeExpiredTrash(b.db, new Date(deletedAt + (TRASH_DAYS + 1) * DAY_MS));
    await converge(a, b);
    for (const d of [a, b]) {
      expect(await d.repos.trash.list()).toEqual([]);
      expect(await d.repos.attachments.get(img)).toBeNull();
    }
  });

  it.each([
    ['the delete syncs first', (a: Device, b: Device) => [a, b]],
    ['the edit syncs first', (a: Device, b: Device) => [b, a]],
  ])('an edit on one device to an object another deleted keeps it on every device, with the edit (%s)', async (_, order) => {
    const { a, b } = await setup();
    const { img, note } = await harbor(a, b);

    await trash(a, note.id);
    await b.repos.objectDocs.save(note.id, { type: 'doc', content: [paragraph('Moved to pier 6'), image(img)] });
    for (const d of order(a, b)) await d.engine.cycle();
    await converge(a, b);

    for (const d of [a, b]) {
      expect(await docText(d, note.id)).toContain('Moved to pier 6');
      expect(await d.repos.objects.findById(note.id)).toMatchObject({ title: 'Harbor' });
      expect(await d.repos.attachments.get(img)).toMatchObject({ data: 'AAEC' });
      expect(await d.repos.trash.list()).toEqual([]); // back, so out of the Trash
      expect(await backlinks(d, note.id)).toEqual(['pier']);
    }
  });

  it('two devices that delete the same object keep one entry: the copy edited last, from the first delete', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T09:00:00.000Z'));
    const { a, b } = await setup();
    const { note } = await harbor(a, b);

    vi.setSystemTime(new Date('2026-12-01T10:00:00.000Z'));
    await trash(a, note.id);
    vi.setSystemTime(new Date('2026-12-01T11:00:00.000Z'));
    await b.repos.objectDocs.save(note.id, { type: 'doc', content: [paragraph('Moved to pier 6')] });
    await trash(b, note.id);
    await a.engine.cycle();
    await b.engine.cycle();
    await converge(a, b);

    for (const d of [a, b]) {
      expect(await d.repos.trash.list()).toEqual([
        { id: note.id, title: 'Harbor', typeId: PAGE, deletedAt: '2026-12-01T10:00:00.000Z' },
      ]);
    }
    await restore(a, note.id);
    await converge(a, b);
    for (const d of [a, b]) expect(await docText(d, note.id)).toContain('Moved to pier 6');
  });

  it('an entry made before the Trash synced reaches the other devices at the update, with its recordings', async () => {
    const { a, b } = await setup();
    const { img, note } = await harbor(a, b);
    // A deletes as an earlier build did: the entry not synced, the image kept apart and its delete synced.
    await a.repos.trash.moveToTrash(note.id);
    await a.db.execute("DELETE FROM sync_dirty WHERE tbl = 'trash'");
    await a.db.execute(
      `INSERT INTO trash_attachments (object_id, id, name, mime, size, data, created_at)
       SELECT ?, id, name, mime, size, data, created_at FROM attachments WHERE id = ?`,
      [note.id, img],
    );
    await a.repos.attachments.remove([img]);
    const columns = JSON.parse((await getMeta(a.db, SYNCED_COLUMNS_KEY)) ?? '{}') as Record<string, string[]>;
    delete columns.trash;
    await setMeta(a.db, SYNCED_COLUMNS_KEY, JSON.stringify(columns));
    await converge(a, b);
    expect(await b.repos.attachments.get(img)).toBeNull();
    expect(await b.repos.trash.list()).toEqual([]);

    await runMigrations(a.db); // the first start of this version
    await converge(a, b);

    expect(await b.repos.trash.list()).toEqual(await a.repos.trash.list());
    expect(await b.repos.trash.list()).toHaveLength(1);
    for (const d of [a, b]) expect(await d.repos.attachments.get(img)).toMatchObject({ data: 'AAEC' });
    await restore(b, note.id);
    await converge(a, b);
    expect(await docText(a, note.id)).toContain('Pier 4 at nine');
  });

  it('an entry keeps the doc and when it was saved, which the merge of two entries reads', async () => {
    const { a, b } = await setup();
    const { note } = await harbor(a, b);
    await trash(a, note.id);
    const [row] = await a.db.select<{ snapshot: string }>('SELECT snapshot FROM trash');
    const snapshot = JSON.parse(row.snapshot) as TrashSnapshot;
    expect(snapshot.docUpdatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(snapshot.doc).toContain('Pier 4 at nine');
  });
});
