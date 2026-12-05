import { describe, it, expect } from 'vitest';
import { createTestClient } from '../lib/db/testClient';
import { runMigrations } from '../lib/db/migrations';
import { createRepos } from '../lib/db/index';
import { createWorkspaceStore } from './useWorkspaceStore';
import { wikilinkNodeJSON } from '../lib/editor/wikilink';
import type { ProseMirrorJSON } from '../types/domain';

// A wikilink stores the label it was made with; a rename does not rewrite the docs that link to the object.
// Everything that reads text out of those docs resolves the link by id instead, so it follows the rename.

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const s = createWorkspaceStore(repos, pageTypeId);
  await s.getState().loadObjects();
  await s.getState().loadObjectTypes();
  const target = await s.getState().createObject(pageTypeId);
  await s.getState().renameObject(target, 'Quarterly plan');
  return { s, repos, pageTypeId, target };
}

const para = (...inline: ProseMirrorJSON[]): ProseMirrorJSON => ({ type: 'doc', content: [{ type: 'paragraph', content: inline }] });
const text = (t: string): ProseMirrorJSON => ({ type: 'text', text: t });

async function source(s: Awaited<ReturnType<typeof setup>>['s'], title: string, doc: ProseMirrorJSON) {
  const id = await s.getState().createObject(s.getState().pageTypeId);
  await s.getState().renameObject(id, title);
  await s.getState().saveDoc(id, doc);
  return id;
}

async function searchIds(s: Awaited<ReturnType<typeof setup>>['s'], query: string) {
  await s.getState().runSearch(query);
  return s.getState().searchResults.map((h) => h.objectId);
}

describe('renaming a linked object', () => {
  it('reindexes every object that links to it, so search finds them by the new title', async () => {
    const { s, repos, target } = await setup();
    const sources: string[] = [];
    for (let i = 0; i < 40; i++) sources.push(await source(s, `Meeting ${i}`, para(text('see '), wikilinkNodeJSON(target, 'Quarterly plan'))));

    await s.getState().renameObject(target, 'Roadmap Zürich');

    const hits = (await repos.search.search('Zürich', 100)).map((h) => h.objectId);
    expect(hits.sort()).toEqual([target, ...sources].sort());
    expect(await repos.search.search('Quarterly', 100)).toEqual([]);
  });

  it('keeps a custom alias in the text, before and after the rename', async () => {
    const { s, target } = await setup();
    const src = await source(s, 'Notes', para(text('see '), wikilinkNodeJSON(target, 'Quarterly plan', 'the big doc')));
    expect(await searchIds(s, 'big')).toEqual([src]);

    await s.getState().renameObject(target, 'Roadmap');

    expect(await searchIds(s, 'big')).toEqual([src]);
    expect(await searchIds(s, 'Roadmap')).toEqual([target]);
  });

  it('shows the new title in the backlink snippets of other links in the same block', async () => {
    const { s, target } = await setup();
    const other = await s.getState().createObject(s.getState().pageTypeId);
    await s.getState().renameObject(other, 'Budget');
    await source(s, 'Notes', para(wikilinkNodeJSON(target, 'Quarterly plan'), text(' needs '), wikilinkNodeJSON(other, 'Budget')));

    await s.getState().renameObject(target, 'Roadmap 東京');
    await s.getState().renameObject(other, 'Budget 2027');

    const [backlink] = await s.getState().getBacklinks(other);
    expect(backlink.snippet).toBe('Roadmap 東京 needs Budget 2027');
  });

  it('shows the new title in the text of a to-do that links to it', async () => {
    const { s, target } = await setup();
    await source(s, 'Notes', {
      type: 'doc',
      content: [{ type: 'taskList', content: [{ type: 'taskItem', attrs: { id: 't1', checked: false }, content: [para(text('Review '), wikilinkNodeJSON(target, 'Quarterly plan')).content![0]] }] }],
    });

    await s.getState().renameObject(target, 'Roadmap');
    await s.getState().loadTasks();

    expect(s.getState().tasks.find((t) => t.taskId === 't1')?.text).toBe('Review Roadmap');
  });
});
