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
  return { ws: ws.getState(), ids, note };
}

describe('notesFor (Ask your notes)', () => {
  it('off: the notes that hold the words, as before', async () => {
    const { ws } = await setup(null);
    const found = await ws.notesFor('Where is the retreat?');
    expect(found.map((n) => n.title)).toEqual(['Retreat reading']);
    expect(found[0].lead).toBeUndefined();
    expect(await ws.notesFor('what?')).toEqual([]);
  });

  it('on: also the notes that say it in other words, led by the lines that do', async () => {
    const { ws } = await setup([{ title: 'Budget call', score: 0.5, pieces: [1, 0] }]);
    const found = await ws.notesFor('Where is the retreat?');
    expect(found.map((n) => n.title)).toEqual(['Budget call', 'Retreat reading']);
    expect(found[0].lead).toEqual(['Offsite', VENUE, RAIN]);
    expect(found[0].body).toBe([RAIN, 'Offsite', VENUE].join('\n'));
  });

  it('reads nothing when neither the words nor the meaning are there', async () => {
    const { ws } = await setup([{ title: 'Garden', score: 0.2 }]);
    expect(await ws.notesFor('capital of Peru')).toEqual([]);
  });

  it('leaves out a note deleted since, and a piece the note no longer has', async () => {
    const { ws } = await setup([{ title: 'Deleted', score: 0.9 }, { title: 'Garden', score: 0.5, pieces: [7] }]);
    const found = await ws.notesFor('vegetables');
    expect(found.map((n) => [n.title, n.lead])).toEqual([['Garden', []]]);
  });
});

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
});
