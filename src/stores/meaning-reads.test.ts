import { describe, expect, it } from 'vitest';
import { createTestClient } from '../lib/db/testClient';
import { runMigrations } from '../lib/db/migrations';
import { createRepos } from '../lib/db/index';
import type { Near } from '../lib/meaning/client';
import type { MeaningSearch } from './meaningReads';
import { createWorkspaceStore } from './useWorkspaceStore';

const p = (t: string) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
const h = (t: string) => ({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: t }] });
const VENUE = 'Maya books the venue in Lucca by 20 February, and asks who needs a single room there.';
const RAIN = 'If it rains we stay in and use the big room, with the projector Tobias brings from work.';

/** A workspace where search by meaning answers `found` (by title), or is off. */
async function setup(found: { title: string; score: number; pieces?: number[] }[] | null) {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const page = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const ids = new Map<string, string>();
  const near = async (): Promise<Near[]> => (found ?? []).map(({ title, score, pieces = [0] }) => ({ objectId: ids.get(title) ?? 'gone', score, pieces }));
  const meaning: MeaningSearch = { near: async () => (found ? near() : null), alike: near };
  const ws = createWorkspaceStore(repos, page, { meaning });
  const note = async (title: string, ...content: object[]) => {
    const id = await ws.getState().createObject(page);
    ids.set(title, id);
    await ws.getState().renameObject(id, title);
    await ws.getState().saveDoc(id, { type: 'doc', content } as Parameters<ReturnType<typeof ws.getState>['saveDoc']>[1]);
    return id;
  };
  await note('Budget call', p(RAIN), h('Offsite'), p(VENUE));
  await note('Retreat reading', p('A retreat from Moscow, 1812.'));
  await note('Garden', p('Tomatoes along the south wall.'));
  await ws.getState().loadObjects();
  return { ws: ws.getState(), ids, note, repos };
}

describe('searchByMeaning (⌘K, AI clients)', () => {
  it('gives the near notes with the line that says it', async () => {
    const { ws, ids } = await setup([{ title: 'Budget call', score: 0.5, pieces: [1] }, { title: 'Garden', score: 0.29 }]);
    expect(await ws.searchByMeaning('retreat')).toEqual([{ objectId: ids.get('Budget call'), title: 'Budget call', snippet: VENUE }]);
  });
  it('keeps short lines found together apart', async () => {
    const { ws, note } = await setup([{ title: 'Shopping', score: 0.5 }]);
    await note('Shopping', p('milk'), p('eggs'));
    expect((await ws.searchByMeaning('groceries'))![0].snippet).toBe('milk · eggs');
  });
  it('says when it is off or did not answer', async () => {
    const { ws } = await setup(null);
    expect(await ws.searchByMeaning('retreat')).toBeNull();
  });
});

describe('relatedNotes', () => {
  it('lists notes alike that share no word, never one already linked', async () => {
    const { ws, ids, note } = await setup([{ title: 'Budget call', score: 0.6 }, { title: 'Garden', score: 0.5 }, { title: 'Retreat reading', score: 0.1 }]);
    const id = await note('Away days', p('Two nights in the countryside.'), { type: 'paragraph', content: [{ type: 'wikilink', attrs: { targetId: ids.get('Garden'), label: 'Garden' } }] });
    const related = await ws.relatedNotes(id, 5);
    expect(related.map((r) => r.title)).toEqual(['Budget call']);
    expect(related[0].snippet).toContain('If it rains');
  });

  it('lists nothing for a note that says too little to be like another, and never one that does', async () => {
    const { ws, note } = await setup([{ title: 'Budget call', score: 0.9 }, { title: 'Stub', score: 0.8 }]);
    const stub = await note('Stub', p('Call back'));
    expect(await ws.relatedNotes(stub, 5)).toEqual([]);
    const id = await note('Away days', p('Two nights in the countryside, with long walks and a fire.'));
    expect((await ws.relatedNotes(id, 5)).map((r) => r.title)).toEqual(['Budget call']);
  });

  it('does not take two notes that name the same person for the same subject', async () => {
    const { ws, note, repos } = await setup(null);
    const person = await repos.objectTypes.create({ name: 'Person', properties: [] });
    await repos.objects.create({ typeId: person.id, title: 'Sam Lee' });
    // Enough other notes for a word in three of them to be rare.
    for (let i = 0; i < 40; i++) await note(`Filler ${i}`, p(`Nothing here matters${i}.`));
    const garden = await note('Herbs', p('Sam Lee has spare wood for the raised beds.'));
    await note('Train', p('Sam Lee books the tickets.'));
    await note('Allotment', p('Raised beds along the path, built with Sam Lee.'));
    await ws.loadObjectTypes();
    await ws.loadObjects();
    expect((await ws.relatedNotes(garden, 5)).map((r) => r.title)).toEqual(['Allotment']);
  });
});
