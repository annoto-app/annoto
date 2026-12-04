import { describe, it, expect } from 'vitest';
import { createTestClient } from '../lib/db/testClient';
import { runMigrations } from '../lib/db/migrations';
import { createRepos } from '../lib/db/index';
import { createWorkspaceStore } from './useWorkspaceStore';
import { extractTodos } from '../lib/editor/doc';
import type { ProseMirrorJSON } from '../types/domain';

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const s = createWorkspaceStore(repos, pageTypeId);
  await s.getState().loadObjects();
  await s.getState().loadObjectTypes();
  return { s, repos, pageTypeId };
}

function docWith(linkTarget: string): ProseMirrorJSON {
  return {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'See ' }, { type: 'wikilink', attrs: { targetId: linkTarget, label: 'Target' } }] },
      {
        type: 'taskList',
        content: [{ type: 'taskItem', attrs: { id: 'todo-1', checked: false, state: 'open' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Call Ada' }] }] }],
      },
    ],
  };
}

describe('duplicateObject', () => {
  it('copies the type, title, properties, tags, body and links into a new object', async () => {
    const { s, repos, pageTypeId } = await setup();
    const target = await s.getState().createObject(pageTypeId, 'Target');
    const typeId = await s.getState().createType({ name: 'Project' });
    await s.getState().updateType(typeId, { properties: [{ id: 'p-stage', name: 'Stage', kind: 'text' }] });
    const id = await s.getState().createObject(typeId, 'Launch');
    await s.getState().setPropertyValue(id, 'p-stage', 'Draft');
    await s.getState().addTag(id, 'work');
    await s.getState().saveDoc(id, docWith(target));
    await s.getState().toggleFavorite(id);

    const copyId = await s.getState().duplicateObject(id);

    expect(copyId).not.toBe('');
    expect(copyId).not.toBe(id);
    const copy = s.getState().objects.find((o) => o.id === copyId)!;
    expect(copy).toMatchObject({ typeId, title: 'Launch (copy)', properties: { 'p-stage': 'Draft' }, inbox: false });
    // A copy is a new object: it is not starred just because the original is.
    expect(copy.favoritePosition ?? null).toBeNull();
    expect((await repos.tags.tagsForObject(copyId)).map((t) => t.name)).toEqual(['work']);
    expect((await repos.links.findBacklinks(target)).map((b) => b.sourceObjectId).sort()).toEqual([id, copyId].sort());
    const doc = await repos.objectDocs.get(copyId);
    expect(extractTodos(doc!).map((t) => t.text)).toEqual(['Call Ada']);
  });

  it('gives the copied to-dos new ids, so each to-do stays one task', async () => {
    const { s, repos, pageTypeId } = await setup();
    const target = await s.getState().createObject(pageTypeId, 'Target');
    const id = await s.getState().createObject(pageTypeId, 'Plan');
    await s.getState().saveDoc(id, docWith(target));

    const copyId = await s.getState().duplicateObject(id);

    const [copied] = extractTodos((await repos.objectDocs.get(copyId))!);
    expect(copied.taskId).not.toBe('todo-1');
    expect(s.getState().tasks.filter((t) => t.text === 'Call Ada')).toHaveLength(2);
  });

  it('names an untitled copy after nothing', async () => {
    const { s, pageTypeId } = await setup();
    const id = await s.getState().createObject(pageTypeId);
    const copyId = await s.getState().duplicateObject(id);
    expect(s.getState().objects.find((o) => o.id === copyId)?.title).toBe('');
  });

  it('returns no id for an object that does not exist', async () => {
    const { s } = await setup();
    expect(await s.getState().duplicateObject('missing')).toBe('');
  });
});
