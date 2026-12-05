import { describe, it, expect } from 'vitest';
import { createTestClient } from '../lib/db/testClient';
import { runMigrations } from '../lib/db/migrations';
import { createRepos } from '../lib/db/index';
import { createWorkspaceStore } from './useWorkspaceStore';
import type { ProseMirrorJSON } from '../types/domain';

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
  return { st, make };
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
    expect(found.map((s) => s.sourceObjectId)).toEqual([lunch, review]); // by note title
    expect(found[0].mentions.map((m) => m.match)).toEqual(['ada lovelace', 'Ada Lovelace']);
  });

  it('Link turns that one mention into a link: a backlink now, out of the list', async () => {
    const { st, make } = await setup();
    const ada = await make('Ada Lovelace');
    const lunch = await make('Lunch', doc(para(text('Lunch with ada lovelace, then coffee with Ada Lovelace.'))));

    await st().linkMention(lunch, ada, 1);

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
});
