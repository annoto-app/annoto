import { describe, it, expect } from 'vitest';
import { createTestClient } from './testClient';
import { runMigrations } from './migrations';
import { createSearchRepo } from './SearchRepo';
import { createObjectTypeRepo } from './ObjectTypeRepo';
import { createObjectRepo } from './ObjectRepo';
import { createLinkRepo } from './LinkRepo';
import { createRelationRepo } from './RelationRepo';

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
  it('puts a note named by the words before one that only mentions them, however short that one is', async () => {
    const s = await repo();
    await s.indexObject({ objectId: 'mention', title: 'Sam Lee', body: 'Kitchen, kitchen' });
    await s.indexObject({ objectId: 'named', title: 'Kitchen renovation', body: 'Budget is fixed; the timeline is not. Start after the holidays. '.repeat(20) });
    await s.indexObject({ objectId: 'half', title: 'Kitchen', body: 'renovation' });
    expect((await s.search('kit')).map((h) => h.objectId).at(-1)).toBe('mention');
    expect((await s.search('kit ren')).map((h) => h.objectId)).toEqual(['named', 'half']);
    await s.indexObject({ objectId: 'inside', title: 'New kit', body: '' });
    expect((await s.search('kit')).map((h) => h.objectId).slice(-2)).toEqual(['inside', 'mention']);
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

  describe('related', () => {
    async function vault(notes: Record<string, [string, string]>) {
      const db = createTestClient();
      await runMigrations(db);
      const typeId = (await createObjectTypeRepo(db).findAll()).find((t) => t.name === 'Page')!.id;
      const s = createSearchRepo(db);
      for (const [id, [title, body]] of Object.entries(notes)) {
        await createObjectRepo(db).create({ id, typeId, title });
        await s.indexObject({ objectId: id, title, body });
      }
      return { db, s };
    }
    const filler = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i): [string, [string, string]] => [`f${i}`, [`Day ${i}`, 'the team said that the work went well this week, and for the rest with us']]));

    it('finds the notes sharing this one’s distinctive words, most alike first; words in every note count for nothing', async () => {
      const { s } = await vault({
        self: ['Offsite planning', 'The team picks the venue for the offsite in Lisbon and the catering budget this week'],
        both: ['Lisbon venue', 'Venue options in Lisbon for the offsite, with catering quotes'],
        two: ['Catering', 'The catering firm in Lisbon sent the quotes'],
        lone: ['Year ahead', 'Notes from a long meeting with many people about many things, and the catering for the year ahead'],
        common: ['Weekly', 'The team said the work went well this week'],
        none: ['Garden', 'Tomatoes and basil'],
        ...filler(6),
      });
      // `lone` shares one word, in a long note: far weaker than the best, so not listed.
      expect((await s.related('self', 5)).map((h) => h.objectId)).toEqual(['both', 'two']);
    });

    it('leaves out the notes already linked to or from it, by a link or a relation', async () => {
      const { db, s } = await vault({
        self: ['Lisbon offsite', 'Venue and catering in Lisbon'],
        linksTo: ['Venue A', 'A venue in Lisbon'],
        linkedFrom: ['Venue B', 'Another venue in Lisbon'],
        related: ['Venue C', 'A third venue in Lisbon'],
        free: ['Venue D', 'A fourth venue in Lisbon'],
        ...filler(8),
      });
      await createLinkRepo(db).syncForObject('self', ['linksTo']);
      await createLinkRepo(db).syncForObject('linkedFrom', ['self']);
      await createRelationRepo(db).syncForObject({ sourceObjectId: 'related', edges: [{ sourcePropertyId: 'p', targetId: 'self' }] });
      expect((await s.related('self', 5)).map((h) => h.objectId)).toEqual(['free']);
    });

    it('is empty for a note not in the index, or sharing nothing distinctive', async () => {
      const { s } = await vault({ self: ['Garden', 'Tomatoes and basil'], other: ['Offsite', 'Lisbon venue'] });
      expect(await s.related('self', 5)).toEqual([]);
      expect(await s.related('missing', 5)).toEqual([]);
    });
  });
});
