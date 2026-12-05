// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTestClient } from './testClient';
import { runMigrations } from './migrations';
import { createRepos } from './index';
import { DATA_FORMAT } from './dataFormat';
import {
  VERSIONS_PER_NOTE,
  VERSION_IDLE_MS,
  VERSION_RUN_MS,
  createVersionRepo,
  pruneVersions,
  thinned,
} from './VersionRepo';
import type { SqlClient } from './SqlClient';
import type { ProseMirrorJSON } from '../../types/domain';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const para = (text: string): ProseMirrorJSON => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const docOf = (...lines: string[]): ProseMirrorJSON => ({ type: 'doc', content: lines.map(para) });
// A block a newer Annoto wrote (#62): it must come back from a version exactly as it was.
const FUTURE = { type: 'futureChart', attrs: { series: [3, 1.5, 2], spec: { x: 'day', nested: { deep: null } } }, content: [para('Q3 numbers')] };

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageType = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!;
  const note = await repos.objects.create({ typeId: pageType.id, title: 'Harbor launch plan' });
  return { db, repos, note };
}

/** The note's doc as if saved `ms` ago. */
const ageDoc = (db: SqlClient, objectId: string, ms: number) =>
  db.execute('UPDATE object_docs SET updated_at = ? WHERE object_id = ?', [new Date(Date.now() - ms).toISOString(), objectId]);
const storedDoc = async (db: SqlClient, objectId: string) =>
  (await db.select<{ doc: string }>('SELECT doc FROM object_docs WHERE object_id = ?', [objectId]))[0]?.doc;

afterEach(() => vi.unstubAllGlobals());

describe('VersionRepo: when a version is kept', () => {
  it('keeps the doc as it stood once it stood still for five minutes, before the next save replaces it', async () => {
    const { db, repos, note } = await setup();
    await repos.objectDocs.save(note.id, docOf('Draft one'));
    await ageDoc(db, note.id, VERSION_IDLE_MS);
    await repos.objectDocs.save(note.id, docOf('Draft two'));

    const versions = createVersionRepo(db);
    const list = await versions.list(note.id);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ objectId: note.id, reason: 'edit', device: '' });
    expect(JSON.parse((await versions.text(list[0].id))!)).toEqual(docOf('Draft one'));
  });

  it('keeps nothing while the note is being typed in', async () => {
    const { db, repos, note } = await setup();
    await repos.objectDocs.save(note.id, docOf('a'));
    await repos.objectDocs.save(note.id, docOf('ab'));
    await ageDoc(db, note.id, VERSION_IDLE_MS - MIN);
    await repos.objectDocs.save(note.id, docOf('abc'));
    expect(await createVersionRepo(db).list(note.id)).toEqual([]);
  });

  it('keeps one an hour while the note keeps changing without a pause', async () => {
    const { db, repos, note } = await setup();
    await repos.objectDocs.save(note.id, docOf('first'));
    await ageDoc(db, note.id, VERSION_IDLE_MS);
    await repos.objectDocs.save(note.id, docOf('second')); // kept: 'first'
    await db.execute('UPDATE doc_versions SET kept_at = ?', [new Date(Date.now() - VERSION_RUN_MS).toISOString()]);
    await repos.objectDocs.save(note.id, docOf('third')); // 'second' was saved a moment ago, but an hour passed
    const texts = await Promise.all((await createVersionRepo(db).list(note.id)).map(async (v) => JSON.parse((await createVersionRepo(db).text(v.id))!)));
    expect(texts).toEqual(expect.arrayContaining([docOf('first'), docOf('second')]));
    expect(texts).toHaveLength(2);
  });

  it('always keeps the doc before a merge, an import or a restore replaces it, but never twice the same', async () => {
    const { db, repos, note } = await setup();
    await repos.objectDocs.save(note.id, docOf('mine'));
    await repos.objectDocs.save(note.id, docOf('merged'), 'merge');
    await repos.objectDocs.save(note.id, docOf('merged'), 'import'); // unchanged: nothing replaced
    await createVersionRepo(db).beforeWrite(note.id, 'something else', 'restore'); // 'merged' …
    await createVersionRepo(db).beforeWrite(note.id, 'and again', 'restore'); // … and once only
    const list = await createVersionRepo(db).list(note.id);
    expect(list.map((v) => v.reason)).toEqual(['restore', 'merge']);
  });

  it('names the device whose pulled doc it was, and this one for a doc saved here since', async () => {
    const { db, repos, note } = await setup();
    const versions = createVersionRepo(db);
    await repos.objectDocs.save(note.id, docOf('from the phone'));
    await ageDoc(db, note.id, MIN); // a pull writes the time the other device saved it
    const [{ updated_at }] = await db.select<{ updated_at: string }>('SELECT updated_at FROM object_docs');
    await versions.noteWriter(note.id, 'phone-3f9a1c', updated_at);
    await repos.objectDocs.save(note.id, docOf('typed here'), 'merge');
    await repos.objectDocs.save(note.id, docOf('typed again'), 'merge');
    expect((await versions.list(note.id)).map((v) => v.device)).toEqual(['', 'phone-3f9a1c']);
  });

  it('never stops a save: a version that cannot be kept is skipped', async () => {
    const { db, repos, note } = await setup();
    await repos.objectDocs.save(note.id, docOf('before'));
    vi.stubGlobal('crypto', { subtle: { digest: () => Promise.reject(new Error('no digest')) } });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await repos.objectDocs.save(note.id, docOf('after'), 'merge');
    expect(JSON.parse((await storedDoc(db, note.id))!)).toEqual(docOf('after'));
    expect(warn).toHaveBeenCalledWith('[annoto] keeping a version of the note failed:', expect.any(Error));
    warn.mockRestore();
  });
});

describe('VersionRepo: savedBetween', () => {
  it('gives the save times kept between two instants, every note, oldest first, for the Weekly review', async () => {
    const { db, repos, note } = await setup();
    const other = await repos.objects.create({ typeId: note.typeId, title: 'Orion budget' });
    // Saved 30, 20 and 10 minutes ago, each then left to stand still.
    for (const [id, text, ago] of [[note.id, 'One', 30], [other.id, 'Two', 20], [note.id, 'Three', 10]] as const) {
      await repos.objectDocs.save(id, docOf(text));
      await ageDoc(db, id, VERSION_IDLE_MS + ago * MIN);
    }
    await repos.objectDocs.save(other.id, docOf('Four'));
    await repos.objectDocs.save(note.id, docOf('Five'));
    const versions = createVersionRepo(db);
    const kept = [...await versions.list(note.id), ...await versions.list(other.id)].map((v) => v.savedAt).sort();
    expect(kept).toHaveLength(3);

    const all = await versions.savedBetween(kept[0], new Date(Date.now() + DAY).toISOString());
    expect(all.map((v) => v.at)).toEqual(kept);
    expect(new Set(all.map((v) => v.objectId))).toEqual(new Set([note.id, other.id]));
    // From inclusive, to exclusive.
    expect(await versions.savedBetween(kept[1], kept[2])).toEqual([all[1]]);
  });
});

describe('VersionRepo: what a version holds', () => {
  it('gives back the doc byte for byte, a block a newer Annoto wrote included, and a restore writes those bytes', async () => {
    const { db, repos, note } = await setup();
    const doc = { type: 'doc', content: [para('Plan'), FUTURE, para('Next steps')] };
    await repos.objectDocs.save(note.id, doc);
    const before = await storedDoc(db, note.id);
    await repos.objectDocs.save(note.id, docOf('rewritten'), 'merge');

    const versions = createVersionRepo(db);
    const [kept] = await versions.list(note.id);
    const text = await versions.text(kept.id);
    expect(text).toBe(before);
    await repos.objectDocs.save(note.id, JSON.parse(text!) as ProseMirrorJSON, 'restore');
    expect(await storedDoc(db, note.id)).toBe(before);
  });

  it('stores it compressed, and as plain text where the platform cannot compress', async () => {
    const { db, repos, note } = await setup();
    const long = docOf(...Array.from({ length: 200 }, (_, i) => `Line ${i} of the launch checklist`));
    await repos.objectDocs.save(note.id, long);
    await repos.objectDocs.save(note.id, docOf('short'), 'merge');
    const [zipped] = await db.select<{ codec: string; size: number }>('SELECT codec, size FROM doc_versions');
    expect(zipped.codec).toBe('gzip');
    expect(zipped.size).toBeLessThan(JSON.stringify(long).length / 4);

    vi.stubGlobal('CompressionStream', undefined);
    await repos.objectDocs.save(note.id, docOf('shorter'), 'merge');
    const versions = createVersionRepo(db);
    const [plain] = await versions.list(note.id);
    expect((await db.select<{ codec: string }>('SELECT codec FROM doc_versions WHERE id = ?', [plain.id]))[0].codec).toBe('json');
    expect(JSON.parse((await versions.text(plain.id))!)).toEqual(docOf('short'));
  });

  it('refuses a version stored in a way this Annoto does not know', async () => {
    const { db, repos, note } = await setup();
    await repos.objectDocs.save(note.id, docOf('x'));
    await repos.objectDocs.save(note.id, docOf('y'), 'merge');
    await db.execute("UPDATE doc_versions SET codec = 'zstd'");
    const [v] = await createVersionRepo(db).list(note.id);
    await expect(createVersionRepo(db).text(v.id)).rejects.toThrow(/can't be read by this Annoto/);
  });
});

describe('thinned', () => {
  const now = new Date('2026-12-05T12:00:00Z');
  const ago = (ms: number, id: number) => ({ id, savedAt: new Date(now.getTime() - ms).toISOString() });

  it('keeps every version of the last day', () => {
    expect(thinned([ago(MIN, 1), ago(2 * MIN, 2), ago(23 * 60 * MIN, 3)], now)).toEqual([]);
  });

  it('keeps the newest of each hour for a week, of each day for a month, of each week after', () => {
    const hour = 60 * MIN;
    const base = Math.floor((now.getTime() - 3 * DAY) / hour) * hour; // the start of an hour three days ago
    const at = (t: number, id: number) => ({ id, savedAt: new Date(t).toISOString() });
    const versions = [
      at(base + 50 * MIN, 1), at(base + 10 * MIN, 2), // one hour, three days ago: 2 goes
      at(base - 20 * MIN, 3), // the hour before: stays
      ago(10 * DAY, 4), ago(10 * DAY + 2 * MIN, 5), // one day, ten days ago: 5 goes
      ago(60 * DAY, 6), ago(60 * DAY + 3 * MIN, 7), // one week, two months ago: 7 goes
    ];
    expect(thinned(versions, now)).toEqual([2, 5, 7]);
  });

  it('keeps at most VERSIONS_PER_NOTE, dropping the oldest', () => {
    const versions = Array.from({ length: VERSIONS_PER_NOTE + 3 }, (_, i) => ago(i * MIN, i));
    expect(thinned(versions, now)).toEqual([VERSIONS_PER_NOTE, VERSIONS_PER_NOTE + 1, VERSIONS_PER_NOTE + 2]);
  });
});

describe('pruneVersions and the Trash', () => {
  it('keeps the versions of a note in the Trash, and drops them when it is deleted for good', async () => {
    const { db, repos, note } = await setup();
    await repos.objectDocs.save(note.id, docOf('one'));
    await repos.objectDocs.save(note.id, docOf('two'), 'merge');
    await repos.trash.moveToTrash(note.id);
    await pruneVersions(db);
    expect(await createVersionRepo(db).list(note.id)).toHaveLength(1);
    await repos.trash.restore(note.id, note.typeId);
    expect(await createVersionRepo(db).list(note.id)).toHaveLength(1); // history survives a trip to the Trash

    await repos.trash.moveToTrash(note.id);
    await repos.trash.purge([note.id]);
    expect(await createVersionRepo(db).list(note.id)).toEqual([]);
  });

  it('drops the versions of a note gone without the Trash (deleted for good on another device)', async () => {
    const { db, repos, note } = await setup();
    await repos.objectDocs.save(note.id, docOf('one'));
    await repos.objectDocs.save(note.id, docOf('two'), 'merge');
    await createVersionRepo(db).noteWriter(note.id, 'phone', 'x');
    await repos.objects.delete(note.id);
    await pruneVersions(db);
    expect(await db.select('SELECT * FROM doc_versions')).toEqual([]);
    expect(await db.select('SELECT * FROM doc_writers')).toEqual([]);
  });

  it('fits the budget by dropping the oldest versions, each note keeping its newest', async () => {
    const { db, repos, note } = await setup();
    const other = await repos.objects.create({ typeId: note.typeId, title: 'Orion notes' });
    for (const [id, word] of [[other.id, 'o1'], [note.id, 'n1'], [note.id, 'n2'], [note.id, 'n3']] as const) {
      await repos.objectDocs.save(id, docOf(word));
      await repos.objectDocs.save(id, docOf(`${word} next`), 'merge');
    }
    const sizes = await db.select<{ size: number }>('SELECT size FROM doc_versions');
    const total = sizes.reduce((sum, r) => sum + r.size, 0);
    await pruneVersions(db, new Date(), total - 1);
    const left = await db.select<{ object_id: string }>('SELECT object_id FROM doc_versions ORDER BY id');
    // o1 is the oldest but the only version of its note: n1 goes instead.
    expect(left.map((r) => r.object_id)).toEqual([other.id, note.id, note.id]);
  });
});

describe('the version tables', () => {
  it('come with the migrations on an existing database, without raising its data format', async () => {
    const db = createTestClient();
    await runMigrations(db);
    await db.execute('DROP TABLE doc_versions');
    await db.execute('DROP TABLE doc_writers');
    await runMigrations(db); // a database from before version history
    const tables = await db.select<{ name: string }>("SELECT name FROM sqlite_master WHERE name IN ('doc_versions', 'doc_writers')");
    expect(tables.map((t) => t.name).sort()).toEqual(['doc_versions', 'doc_writers']);
    expect((await db.select<{ user_version: number }>('PRAGMA user_version'))[0].user_version).toBe(DATA_FORMAT);
  });

  it('never sync', async () => {
    const { SYNCED_TABLES } = await import('../sync/tables');
    expect(SYNCED_TABLES.map((t) => t.name)).not.toContain('doc_versions');
    expect(SYNCED_TABLES.map((t) => t.name)).not.toContain('doc_writers');
  });
});
