// @vitest-environment node
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { createTestClient } from './testClient';
import { createRepos } from './index';
import { runMigrations } from './migrations';
import { catchUpSearch } from './searchCatchUp';
import { SEARCH_INDEX_KEY } from './SearchRepo';
import type { SqlClient } from './SqlClient';
import { shareWriteQueue } from './writeQueue';
import { paragraphDoc } from '../editor/content';
import { rebuildAllDerived } from '../sync/derived';
import { getMeta, setMeta } from '../sync/rows';

const OLD = '2026-01-01T00:00:00.000Z';

async function workspace(notes: number, path?: string) {
  const db = createTestClient(path);
  await runMigrations(db);
  const repos = createRepos(db);
  const typeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  for (let i = 0; i < notes; i++) {
    await repos.objects.create({ id: `n${i}`, typeId, title: `Note ${i}` });
    await repos.objectDocs.save(`n${i}`, paragraphDoc(`harbor ${i}`));
  }
  // Written long ago, so only what a test changes counts as changed.
  await db.execute(`UPDATE objects SET updated_at = '${OLD}'`);
  await db.execute(`UPDATE object_docs SET updated_at = '${OLD}'`);
  return { db, repos, typeId };
}

/** `db`, with what ran on it; `stop` makes the statement it answers true for fail, as when the app is closed there. */
function watched(db: SqlClient, stop: (sql: string) => boolean = () => false) {
  const ran: string[] = [];
  const seen = (sql: string) => {
    if (stop(sql)) throw new Error('closed');
    ran.push(sql);
  };
  const client: SqlClient = {
    execute: async (sql, params) => { seen(sql); await db.execute(sql, params); },
    select: async (sql, params) => { seen(sql); return db.select(sql, params); },
  };
  return { client, count: (re: RegExp) => ran.filter((sql) => re.test(sql)).length };
}

const WRITES = /INSERT INTO search_index/;
const DOC_READS = /SELECT object_id, doc FROM object_docs/;
const found = async (db: SqlClient, words: string) => (await createRepos(db).search.search(words, 1000)).map((h) => h.objectId).sort();

describe('the search catch-up at start', () => {
  it('indexes every note once, and a start with nothing left reads and writes none', async () => {
    const { db } = await workspace(250);
    await catchUpSearch(db);
    expect(await found(db, 'harbor')).toHaveLength(250);

    const next = watched(db);
    await catchUpSearch(next.client);
    expect(next.count(WRITES)).toBe(0);
    expect(next.count(DOC_READS)).toBe(0);
  });

  it('heals what a save or a delete cut short left behind', async () => {
    const { db, repos } = await workspace(4);
    await repos.links.syncForObject('n3', ['n0']);
    await repos.objectDocs.save('n3', { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'wikilink', attrs: { targetId: 'n0', label: 'Note 0' } }] }] });
    await db.execute(`UPDATE object_docs SET updated_at = '${OLD}'`);
    await catchUpSearch(db);

    await repos.objects.update('n0', { title: 'Lantern' }); // the notes linking to it show the title too
    await repos.objectDocs.save('n1', paragraphDoc('velvet'));
    await repos.objects.delete('n2');
    await catchUpSearch(db);

    expect(await found(db, 'lantern')).toEqual(['n0', 'n3']);
    expect(await found(db, 'velvet')).toEqual(['n1']);
    expect(await db.select('SELECT object_id FROM search_index ORDER BY object_id')).toEqual(['n0', 'n1', 'n3'].map((id) => ({ object_id: id })));
  });

  it('goes on where a start cut short stopped, and search answers from the old entries meanwhile', async () => {
    const { db } = await workspace(300);
    await catchUpSearch(db);
    await db.execute("UPDATE search_index SET body = 'marble'"); // as an earlier version read the notes
    await setMeta(db, SEARCH_INDEX_KEY, JSON.stringify({ version: 0, since: OLD }));

    let writes = 0;
    const cut = watched(db, (sql) => WRITES.test(sql) && ++writes > 2);
    await expect(catchUpSearch(cut.client)).rejects.toThrow('closed');
    expect(await found(db, 'harbor')).toHaveLength(200);

    const next = watched(db);
    await catchUpSearch(next.client);
    expect(next.count(WRITES)).toBe(1); // the hundred left, not all three hundred
    expect(await found(db, 'harbor')).toHaveLength(300);
    expect(await found(db, 'marble')).toEqual([]);
  });

  it('never writes under a save made meanwhile', async () => {
    const { db, repos } = await workspace(3);
    const save = async () => {
      await repos.objectDocs.save('n1', paragraphDoc('velvet'));
      await repos.search.indexObject({ objectId: 'n1', title: 'Note 1', body: 'velvet' });
    };
    let saved: Promise<void> | null = null;
    const during: SqlClient = {
      execute: (sql, params) => db.execute(sql, params),
      select: async (sql, params) => {
        const rows = await db.select(sql, params);
        if (DOC_READS.test(sql)) saved ??= save(); // the old text is read, not written yet
        return rows as never;
      },
    };
    shareWriteQueue(during, db); // as the app's client and its write hook do
    await catchUpSearch(during);
    await saved;
    expect(await db.select("SELECT body FROM search_index WHERE object_id = 'n1'")).toEqual([{ body: 'velvet' }]);
  });

  it('makes a damaged index anew: a search that meets the damage still answers, and the next start repairs it', async () => {
    const path = join(mkdtempSync(join(tmpdir(), 'annoto-')), 'annoto.db');
    const { db, repos } = await workspace(3, path);
    await catchUpSearch(db);
    const raw = new Database(path);
    raw.unsafeMode();
    raw.exec('DELETE FROM search_index_data WHERE id > 10'); // its words; 1 and 10 are its own bookkeeping
    raw.close();

    expect(await repos.search.search('harbor')).toHaveLength(3); // the plain query
    expect(await getMeta(db, SEARCH_INDEX_KEY)).toBe('damaged');
    await catchUpSearch(db);
    await db.execute("INSERT INTO search_index(search_index) VALUES('integrity-check')");
    expect(await db.select("SELECT object_id FROM search_index WHERE search_index MATCH 'harbor'")).toHaveLength(3);
  });

  it('indexes a note holding half an emoji, which SQLite could not store as text', async () => {
    const { db, repos } = await workspace(1);
    await repos.objectDocs.save('n0', paragraphDoc('harbor \ud83d'));
    await catchUpSearch(db);
    expect(await db.select('SELECT body FROM search_index')).toEqual([{ body: 'harbor \ufffd' }]);
  });

  it('has nothing to do after a join, which indexed every note', async () => {
    const { db, repos } = await workspace(3);
    await rebuildAllDerived(repos, db);
    const start = watched(db);
    await catchUpSearch(start.client);
    expect(start.count(WRITES)).toBe(0);
  });
});
