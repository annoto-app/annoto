import { describe, expect, it } from 'vitest';
import { createTestClient } from './testClient';
import { runMigrations } from './migrations';
import { createRepos } from './index';
import { DATA_FORMAT } from './dataFormat';
import { SYNCED_TABLES } from '../sync/tables';

const doc = (t: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] });

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const page = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const note = async (title: string) => (await repos.objects.create({ typeId: page, title })).id;
  /** The notes waiting, with what is indexed out of the way. */
  const index = async () => { for (const w of (await repos.meaning.waiting(99)).notes) await repos.meaning.save({ ...w, gist: '01', pieces: '02ff' }); };
  const waiting = async () => (await repos.meaning.waiting(99)).notes.map((w) => w.objectId);
  return { db, repos, page, note, index, waiting };
}

describe('MeaningRepo', () => {
  it('a note waits until its vectors are kept, and again after its text or title changes', async () => {
    const { repos, note, index, waiting } = await setup();
    const a = await note('Offsite');
    const b = await note('Garden');
    await repos.objectDocs.save(b, doc('Tomatoes.'));
    expect((await waiting()).sort()).toEqual([a, b].sort());
    await index();
    expect(await waiting()).toEqual([]);
    // A later edit: the clock of the test may not have moved.
    await repos.objectDocs.save(b, doc('Tomatoes and beans.'));
    await bump(repos, b);
    expect(await waiting()).toEqual([b]);
  });

  it('counts all that wait and gives the last edited of them', async () => {
    const { db, repos, note } = await setup();
    const ids = [await note('A'), await note('B'), await note('C')];
    for (const [i, id] of ids.entries()) await db.execute('UPDATE objects SET updated_at = ? WHERE id = ?', [`2026-12-0${i + 1}`, id]);
    expect(await repos.meaning.waiting(2)).toMatchObject({ total: 3, notes: [{ objectId: ids[2] }, { objectId: ids[1] }] });
  });

  it('keeps vectors as bytes and says how much room they take', async () => {
    const { db, repos, note, index } = await setup();
    await note('Offsite');
    await index();
    expect(await db.select('SELECT hex(gist) AS gist, hex(pieces) AS pieces FROM meaning_index')).toEqual([{ gist: '01', pieces: '02FF' }]);
    expect(await repos.meaning.size()).toEqual({ notes: 1, bytes: 3 });
    await repos.meaning.clear();
    expect(await repos.meaning.size()).toEqual({ notes: 1, bytes: 0 });
  });

  it('a note moved to the Trash or deleted takes its vectors with it, and a late save does not bring them back', async () => {
    const { repos, note, index } = await setup();
    const gone = await note('Old plan');
    const [row] = (await repos.meaning.waiting(99)).notes;
    await index();
    await repos.trash.moveToTrash(gone);
    expect((await repos.meaning.size()).bytes).toBe(0);
    await repos.meaning.save({ ...row, gist: '01', pieces: '02' });
    expect((await repos.meaning.size()).bytes).toBe(0);
  });

  it('a note restored from the Trash is read again', async () => {
    const { repos, note, index, waiting, page } = await setup();
    const id = await note('Old plan');
    await index();
    await repos.trash.moveToTrash(id);
    await repos.trash.restore(id, page);
    expect(await waiting()).toEqual([id]);
  });

  it('never syncs', () => {
    expect(SYNCED_TABLES.map((t) => t.name)).not.toContain('meaning_index');
  });

  it('a database from before gains the index at the next start, its notes and its data format as they were', async () => {
    const { db, repos, note } = await setup();
    const id = await note('Offsite');
    await db.execute('DROP TABLE meaning_index');
    await runMigrations(db);
    expect((await repos.meaning.waiting(99)).notes.map((w) => w.objectId)).toEqual([id]);
    expect(await db.select('PRAGMA user_version')).toEqual([{ user_version: DATA_FORMAT }]);
    // And the next start keeps what was indexed.
    await repos.meaning.save({ ...(await repos.meaning.waiting(1)).notes[0], gist: '01', pieces: '02' });
    await runMigrations(db);
    expect(await repos.meaning.waiting(99)).toEqual({ total: 0, notes: [] });
  });
});

/** Moves a note's edit time on, whatever the clock says. */
async function bump(repos: ReturnType<typeof createRepos>, id: string): Promise<void> {
  const before = (await repos.objects.findById(id))!.updatedAt;
  while (new Date().toISOString() <= before) await new Promise((r) => setTimeout(r, 1));
  await repos.objects.update(id, { title: 'Garden' });
}
