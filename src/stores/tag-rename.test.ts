import { describe, it, expect, vi } from 'vitest';
import { createTestClient } from '../lib/db/testClient';
import { runMigrations } from '../lib/db/migrations';
import { createRepos } from '../lib/db/index';
import { createWorkspaceStore } from './useWorkspaceStore';

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const s = createWorkspaceStore(repos, pageTypeId);
  await s.getState().loadObjectTypes();
  const make = async (...tags: string[]) => {
    const id = await s.getState().createObject(pageTypeId);
    for (const t of tags) await s.getState().addTag(id, t);
    return id;
  };
  const tagId = (name: string) => s.getState().tags.find((t) => t.name === name)?.id;
  const namesOf = async (id: string) => (await s.getState().getObjectTags(id)).map((t) => t.name).sort();
  return { s, make, tagId, namesOf };
}

describe('renaming a tag', () => {
  it('renames it on every object that has it at once, and Undo puts the name back', async () => {
    const { s, make, tagId, namesOf } = await setup();
    const ids = [await make('desing', 'work'), await make('desing'), await make('desing')];

    await s.getState().renameTag(tagId('desing')!, 'Design ✏️');

    for (const id of ids) expect(await namesOf(id)).toContain('Design ✏️');
    expect([...s.getState().tagMembership.values()].flat()).not.toContain('desing');
    expect(s.getState().tagUndo).toMatchObject({ kind: 'rename', from: 'desing', to: 'Design ✏️' });

    await s.getState().undoTagChange();

    for (const id of ids) expect(await namesOf(id)).toContain('desing');
    expect(s.getState().tagUndo).toBeNull();
  });
});

describe('merging tags', () => {
  it('moves every object to the target, once each, and removes the source', async () => {
    const { s, make, tagId, namesOf } = await setup();
    const onlySource = await make('ux');
    const both = await make('ux', 'design');
    const onlyTarget = await make('design');
    const many = [];
    for (let i = 0; i < 50; i++) many.push(await make('ux'));

    const target = tagId('design')!;
    await s.getState().mergeTags(tagId('ux')!, target);

    expect(tagId('ux')).toBeUndefined();
    expect(await namesOf(onlySource)).toEqual(['design']);
    expect(await namesOf(both)).toEqual(['design']);
    expect(await namesOf(onlyTarget)).toEqual(['design']);
    expect((await s.getState().getTagObjects(target)).length).toBe(53);
  });

  it('Undo brings the source back with its color and objects, and takes the target off the ones that lacked it', async () => {
    const { s, make, tagId, namesOf } = await setup();
    const onlySource = await make('ux');
    const both = await make('ux', 'design');
    const onlyTarget = await make('design');
    await s.getState().setTagColor(tagId('ux')!, 'teal');

    await s.getState().mergeTags(tagId('ux')!, tagId('design')!);
    expect(s.getState().tagUndo).toMatchObject({ kind: 'merge', source: { name: 'ux' }, target: { name: 'design' } });
    const restored = await s.getState().undoTagChange();

    expect(restored).toBe(tagId('ux'));
    expect(s.getState().tags.find((t) => t.name === 'ux')?.color).toBe('teal');
    expect(await namesOf(onlySource)).toEqual(['ux']);
    expect(await namesOf(both)).toEqual(['design', 'ux']);
    expect(await namesOf(onlyTarget)).toEqual(['design']);
  });

  it('forgets the Undo once dismissed', async () => {
    const { s, make, tagId } = await setup();
    await make('a');
    await s.getState().renameTag(tagId('a')!, 'b');
    s.getState().dismissTagUndo();
    expect(s.getState().tagUndo).toBeNull();
    expect(await s.getState().undoTagChange()).toBeNull();
    expect(tagId('b')).toBeDefined();
  });

  it('offers Undo for a few seconds only', async () => {
    const { s, make, tagId } = await setup();
    await make('a');
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    try {
      await s.getState().renameTag(tagId('a')!, 'b');
      vi.advanceTimersByTime(7_000);
      expect(s.getState().tagUndo).not.toBeNull();
      vi.advanceTimersByTime(2_000);
      expect(s.getState().tagUndo).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
