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

describe('deleting a tag', () => {
  it('Undo puts it back with its color, on every object that had it, and in the templates that add it', async () => {
    const { s, make, tagId, namesOf } = await setup();
    const both = await make('design', 'work');
    const one = await make('design');
    const gone = await make('design');
    const other = await make('work');
    await s.getState().setTagColor(tagId('design')!, 'teal');
    const before = tagId('design')!;
    const page = s.getState().pageTypeId;
    const template = { id: 't1', name: 'Brief', doc: { type: 'doc', content: [] }, tagIds: [tagId('work')!, before] };
    await s.getState().setTypeTemplates(page, { templates: [template], defaultId: null });

    await s.getState().deleteTag(before);
    expect(tagId('design')).toBeUndefined();
    expect(s.getState().tagUndo).toMatchObject({ kind: 'delete', tag: { name: 'design', color: 'teal' } });
    await s.getState().deleteObject(gone);
    const restored = await s.getState().undoTagChange();

    expect(restored).toBe(tagId('design'));
    expect(s.getState().tags.find((t) => t.name === 'design')?.color).toBe('teal');
    expect(await namesOf(both)).toEqual(['design', 'work']);
    expect(await namesOf(one)).toEqual(['design']);
    expect(await namesOf(other)).toEqual(['work']);
    const [brief] = s.getState().objectTypes.find((t) => t.id === page)!.templates!.templates;
    expect(brief.tagIds).toEqual([tagId('work'), restored]);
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
