import { describe, it, expect } from 'vitest';
import { createTestClient } from '../lib/db/testClient';
import { runMigrations } from '../lib/db/migrations';
import { createRepos } from '../lib/db/index';
import { createWorkspaceStore } from './useWorkspaceStore';
import type { ProseMirrorJSON } from '../types/domain';
import { mentionKey } from '../lib/editor/mentions';

const para = (...content: ProseMirrorJSON[]): ProseMirrorJSON => ({ type: 'paragraph', content });
const text = (t: string): ProseMirrorJSON => ({ type: 'text', text: t });
const doc = (...content: ProseMirrorJSON[]): ProseMirrorJSON => ({ type: 'doc', content });
const bullets = (...items: string[]): ProseMirrorJSON => ({ type: 'bulletList', content: items.map((t) => ({ type: 'listItem', content: [para(text(t))] })) });

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  const st = () => store.getState();
  const make = async (title: string, body?: ProseMirrorJSON) => {
    const id = await st().createObject(pageTypeId, title);
    if (body) await st().saveDoc(id, body);
    return id;
  };
  return { st, make, repos, pageTypeId };
}

describe('unlinked mentions', () => {
  it('lists the notes that name an object in plain text, also in a list, and leaves out linked and look-alike ones', async () => {
    const { st, make } = await setup();
    const ada = await make('Ada Lovelace');
    const lunch = await make('Lunch', doc(para(text('Lunch with ada lovelace, then coffee with Ada Lovelace.'))));
    const review = await make('Weekly review', doc(bullets('Shipped the page', 'Ada Lovelace joins on Monday')));
    await make('Linked', doc(para({ type: 'wikilink', attrs: { targetId: ada, label: 'Ada Lovelace' } })));
    await make('Look-alike', doc(para(text('The Ada Lovelaces of the world'))));
    await make('Code', doc({ type: 'codeBlock', content: [text('ada lovelace')] }));

    const found = await st().getUnlinkedMentions(ada);
    expect(found.map((s) => s.sourceObjectId).sort()).toEqual([lunch, review].sort());
    expect(found.find((s) => s.sourceObjectId === lunch)!.mentions.map((m) => m.match)).toEqual(['ada lovelace', 'Ada Lovelace']);
  });

  it('Link turns that one mention into a link: a backlink now, out of the list', async () => {
    const { st, make } = await setup();
    const ada = await make('Ada Lovelace');
    const lunch = await make('Lunch', doc(para(text('Lunch with ada lovelace, then coffee with Ada Lovelace.'))));

    await st().linkMentions(ada, [{ sourceId: lunch, occurrences: [1] }]);

    const saved = await st().getDoc(lunch);
    expect(saved.content![0].content).toEqual([
      text('Lunch with ada lovelace, then coffee with '),
      { type: 'wikilink', attrs: { targetId: ada, label: 'Ada Lovelace' } },
      text('.'),
    ]);
    expect((await st().getBacklinks(ada)).map((b) => b.sourceObjectId)).toEqual([lunch]);
    const left = await st().getUnlinkedMentions(ada);
    expect(left[0].mentions.map((m) => m.match)).toEqual(['ada lovelace']);
    expect(st().docReplacedIds).toEqual([lunch]); // an open editor of that note reloads; others stay
  });

  it('puts the surest notes first, then the newest: a capitalised name before a lower-case one', async () => {
    const { st, make } = await setup();
    const ada = await make('Ada Lovelace');
    const lower = await make('Lower', doc(para(text('lunch with ada lovelace'))));
    const proper = await make('Proper', doc(para(text('Lunch with Ada Lovelace'))));
    expect((await st().getUnlinkedMentions(ada)).map((s) => s.sourceObjectId)).toEqual([proper, lower]);
  });

  it('Link all links every mention of every note at once, and Undo puts the notes back', async () => {
    const { st, make } = await setup();
    const ada = await make('Ada Lovelace');
    const lunch = await make('Lunch', doc(para(text('Lunch with Ada Lovelace, then coffee with Ada Lovelace.'))));
    const review = await make('Review', doc(bullets('Ada Lovelace joins on Monday')));
    const before = await st().getDoc(lunch);

    const found = await st().getUnlinkedMentions(ada);
    const undo = await st().linkMentions(ada, found.map((s) => ({ sourceId: s.sourceObjectId, occurrences: s.mentions.flatMap((m) => m.occurrences) })));
    expect(await st().getUnlinkedMentions(ada)).toEqual([]);
    expect((await st().getBacklinks(ada)).map((b) => b.sourceObjectId).sort()).toEqual([lunch, review].sort());

    await undo!();
    expect(await st().getDoc(lunch)).toEqual(before);
    expect((await st().getUnlinkedMentions(ada)).length).toBe(2);
    expect(await st().getBacklinks(ada)).toEqual([]);
  });

  it('Undo leaves a note edited after the Link alone', async () => {
    const { st, make } = await setup();
    const ada = await make('Ada Lovelace');
    const lunch = await make('Lunch', doc(para(text('Lunch with Ada Lovelace.'))));
    const undo = await st().linkMentions(ada, [{ sourceId: lunch, occurrences: [0] }]);
    const edited = doc(para(text('Rewritten since.')));
    await st().saveDoc(lunch, edited);
    await undo!();
    expect(await st().getDoc(lunch)).toEqual(edited);
  });

  it('gives no undo when the mentions moved since they were listed', async () => {
    const { st, make } = await setup();
    const ada = await make('Ada Lovelace');
    const lunch = await make('Lunch', doc(para(text('Lunch with Ada Lovelace.'))));
    expect(await st().linkMentions(ada, [{ sourceId: lunch, occurrences: [4] }])).toBeNull();
  });

  it('Ignore keeps a line, or a whole note, out of the list across restarts, and Undo brings it back', async () => {
    const { st, make, repos, pageTypeId } = await setup();
    const ada = await make('Ada Lovelace');
    const lunch = await make('Lunch', doc(para(text('Lunch with Ada Lovelace.')), para(text('Ada Lovelace pays.'))));
    const review = await make('Review', doc(para(text('Ada Lovelace joins.'))));
    const [first] = (await st().getUnlinkedMentions(ada)).find((s) => s.sourceObjectId === lunch)!.mentions;

    const undoLine = await st().ignoreMention(ada, { sourceId: lunch, snippet: mentionKey(first) });
    await st().ignoreMention(ada, { sourceId: review, snippet: null });

    // A fresh store on the same database: the ignores are kept.
    const again = createWorkspaceStore(repos, pageTypeId);
    await again.getState().loadObjectTypes();
    await again.getState().loadObjects();
    const left = await again.getState().getUnlinkedMentions(ada);
    expect(left.map((s) => s.sourceObjectId)).toEqual([lunch]);
    expect(left[0].mentions.map((m) => m.after)).toEqual([' pays.']);

    await undoLine();
    expect((await st().getUnlinkedMentions(ada))[0].mentions).toHaveLength(2);
  });
});
