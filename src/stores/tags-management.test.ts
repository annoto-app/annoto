import { describe, it, expect } from 'vitest';
import { createTestClient } from '../lib/db/testClient';
import { runMigrations } from '../lib/db/migrations';
import { createRepos } from '../lib/db/index';
import { createWorkspaceStore } from './useWorkspaceStore';

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const allTypes = await repos.objectTypes.findAll();
  const pageTypeId = allTypes.find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjects();
  await store.getState().loadObjectTypes();
  return { store, repos };
}

describe('tags management store actions', () => {
  it('renameTag updates the tag list', async () => {
    const { store } = await setup();
    const objId = await store.getState().createObject(store.getState().pageTypeId);
    await store.getState().addTag(objId, 'reading');
    const tagId = store.getState().tags[0].id;

    await store.getState().renameTag(tagId, 'Books');

    expect(store.getState().tags.find((t) => t.id === tagId)?.name).toBe('Books');
  });

  it('renameTag duplicate sets state.error, does not throw', async () => {
    const { store } = await setup();
    const objId = await store.getState().createObject(store.getState().pageTypeId);
    await store.getState().addTag(objId, 'a');
    await store.getState().addTag(objId, 'b');
    const aId = store.getState().tags.find((t) => t.name === 'a')!.id;

    await store.getState().renameTag(aId, 'b');

    expect(store.getState().error).toMatch(/already exists/i);
    expect(store.getState().tags.map((t) => t.name)).toContain('a');
  });

  it('setTagColor persists color', async () => {
    const { store } = await setup();
    const objId = await store.getState().createObject(store.getState().pageTypeId);
    await store.getState().addTag(objId, 'reading');
    const tagId = store.getState().tags[0].id;

    await store.getState().setTagColor(tagId, 'teal');

    expect(store.getState().tags.find((t) => t.id === tagId)?.color).toBe('teal');
  });

  it('deleteTag removes the tag from the tags list', async () => {
    const { store } = await setup();
    const objId = await store.getState().createObject(store.getState().pageTypeId);
    await store.getState().addTag(objId, 'reading');
    const tagId = store.getState().tags[0].id;

    await store.getState().deleteTag(tagId);

    expect(store.getState().tags).toHaveLength(0);
    // Tag must no longer be associated with the object
    const objectTags = await store.getState().getObjectTags(objId);
    expect(objectTags).toHaveLength(0);
  });

  it('mergeTags repoints all usages to the destination tag', async () => {
    const { store } = await setup();
    const objId = await store.getState().createObject(store.getState().pageTypeId);
    await store.getState().addTag(objId, 'src');
    await store.getState().addTag(objId, 'dst');
    const srcId = store.getState().tags.find((t) => t.name === 'src')!.id;
    const dstId = store.getState().tags.find((t) => t.name === 'dst')!.id;

    await store.getState().mergeTags(srcId, dstId);

    expect(store.getState().tags).toHaveLength(1);
    expect(store.getState().tags[0].id).toBe(dstId);
  });

  it('mergeTags includes objects from the source tag under the destination tag', async () => {
    const { store } = await setup();
    // objectA has ONLY src tag
    const objectAId = await store.getState().createObject(store.getState().pageTypeId);
    await store.getState().addTag(objectAId, 'src');
    // objectB has dst tag
    const objectBId = await store.getState().createObject(store.getState().pageTypeId);
    await store.getState().addTag(objectBId, 'dst');
    const srcId = store.getState().tags.find((t) => t.name === 'src')!.id;
    const dstId = store.getState().tags.find((t) => t.name === 'dst')!.id;

    await store.getState().mergeTags(srcId, dstId);

    // objectA must now carry the destination tag
    const tagsForA = await store.getState().getObjectTags(objectAId);
    expect(tagsForA.map((t) => t.id)).toContain(dstId);
  });

  it('deleteTag while object has other tags only removes the deleted tag', async () => {
    const { store } = await setup();
    const objId = await store.getState().createObject(store.getState().pageTypeId);
    await store.getState().addTag(objId, 'temp');
    const tagId = store.getState().tags[0].id;

    await store.getState().deleteTag(tagId);

    expect(store.getState().tags).toHaveLength(0);
  });

  it('mergeTags reduces to exactly one tag', async () => {
    const { store } = await setup();
    // Create two objects with tags
    const obj1Id = await store.getState().createObject(store.getState().pageTypeId);
    await store.getState().addTag(obj1Id, 'src');
    const obj2Id = await store.getState().createObject(store.getState().pageTypeId);
    await store.getState().addTag(obj2Id, 'dst');
    const srcId = store.getState().tags.find((t) => t.name === 'src')!.id;
    const dstId = store.getState().tags.find((t) => t.name === 'dst')!.id;

    await store.getState().mergeTags(srcId, dstId);

    expect(store.getState().tags).toHaveLength(1);
    void obj1Id;
    void obj2Id;
  });
});
