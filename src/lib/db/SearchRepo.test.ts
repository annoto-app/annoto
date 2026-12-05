import { describe, it, expect } from 'vitest';
import { createTestClient } from './testClient';
import { runMigrations } from './migrations';
import { createSearchRepo } from './SearchRepo';

async function repo() {
  const db = createTestClient();
  await runMigrations(db);
  return createSearchRepo(db);
}

describe('SearchRepo', () => {
  it('mentioning finds the notes whose text holds the words in a row, any case, never the note itself', async () => {
    const s = await repo();
    await s.indexObject({ objectId: 'self', title: 'Ada Lovelace', body: 'About Ada Lovelace' });
    await s.indexObject({ objectId: 'a', title: 'Lunch', body: 'Lunch with ada lovelace today' });
    await s.indexObject({ objectId: 'b', title: 'Apart', body: 'Ada met Lovelace' });
    await s.indexObject({ objectId: 'c', title: 'Ada Lovelace in a title only', body: 'nothing here' });
    expect(await s.mentioning('Ada Lovelace', 'self', 10)).toEqual(['a']);
    expect(await s.mentioning('"*', 'self', 10)).toEqual([]); // no words: no query, nothing an FTS operator could break
  });
  it('searchAny finds notes holding any of the words, a title match first, with their whole text', async () => {
    const s = await repo();
    await s.indexObject({ objectId: 'body', title: 'Offsite', body: 'Ines keeps the budget for the offsite' });
    await s.indexObject({ objectId: 'title', title: 'Budget 2027', body: 'numbers' });
    await s.indexObject({ objectId: 'none', title: 'Garden', body: 'tomatoes' });
    const hits = await s.searchAny(['budget'], 10);
    expect(hits.map((h) => h.objectId)).toEqual(['title', 'body']);
    expect(hits[1].body).toBe('Ines keeps the budget for the offsite');
    expect((await s.searchAny(['Ines', 'tomato'], 10)).map((h) => h.objectId).sort()).toEqual(['body', 'none']);
    expect(await s.searchAny(['"*', ' '], 10)).toEqual([]); // no words: no query an FTS operator could break
  });
  it('indexes and finds by title and body', async () => {
    const s = await repo();
    await s.indexObject({ objectId: 'a', title: 'Q3 Launch', body: 'pricing and marketing' });
    await s.indexObject({ objectId: 'b', title: 'Notes', body: 'random text' });
    expect((await s.search('launch')).map((h) => h.objectId)).toContain('a');
    const byBody = await s.search('pricing');
    expect(byBody.map((h) => h.objectId)).toContain('a');
    expect(byBody.map((h) => h.objectId)).not.toContain('b');
  });
  it('matches a prefix', async () => {
    const s = await repo();
    await s.indexObject({ objectId: 'a', title: 'Launch plan', body: '' });
    expect((await s.search('lau')).map((h) => h.objectId)).toContain('a');
  });
  it('reindex (delete+insert) is idempotent and updates content', async () => {
    const s = await repo();
    await s.indexObject({ objectId: 'a', title: 'Old', body: '' });
    await s.indexObject({ objectId: 'a', title: 'New', body: '' });
    expect((await s.search('New')).length).toBe(1);
    expect((await s.search('Old')).length).toBe(0);
  });
  it('removeObject drops it', async () => {
    const s = await repo();
    await s.indexObject({ objectId: 'a', title: 'Gone', body: '' });
    await s.removeObject('a');
    expect((await s.search('Gone')).length).toBe(0);
  });
  it('blank query returns []', async () => {
    const s = await repo();
    expect(await s.search('   ')).toEqual([]);
  });
  it('reindexAll rebuilds from rows', async () => {
    const s = await repo();
    await s.reindexAll([{ objectId: 'a', title: 'Alpha', body: '' }, { objectId: 'b', title: 'Beta', body: '' }]);
    expect(await s.count()).toBe(2);
    expect((await s.search('Beta')).map((h) => h.objectId)).toEqual(['b']);
  });
});
