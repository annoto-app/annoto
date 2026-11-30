import { describe, it, expect } from 'vitest';
import { BUILTIN_COLLECTIONS } from './collectionSeeds';
import { runCollection } from './engine';
import type { AnnotoObject, ObjectType } from '../../types/domain';
import type { CollectionDef, EngineData } from './types';

const byId = (id: string): CollectionDef => {
  const c = BUILTIN_COLLECTIONS.find((x) => x.id === id);
  if (!c) throw new Error('missing ' + id);
  return c;
};
const types: ObjectType[] = [{ id: 'page', name: 'Page', icon: null, color: null, isBuiltin: true, properties: [], createdAt: '', updatedAt: '' }];

describe('BUILTIN_COLLECTIONS', () => {
  it('Inbox: object source, filters the inbox flag, table+list views', () => {
    const inbox = byId('inbox');
    expect(inbox.source).toEqual({ entity: 'object', typeIds: 'any' });
    expect(inbox.filter.rules[0]).toMatchObject({ prop: 'inbox', cmp: 'checked' });
    expect(inbox.views.map((v) => v.surface)).toEqual(['table', 'list']);
  });
  it('Tasks: block source, all todos (no state rule — surfaces group done), agenda+board+table', () => {
    const tasks = byId('tasks');
    expect(tasks.source).toEqual({ entity: 'block' });
    // No state rule: done tasks must reach the surfaces (agenda Done section, board Done column)
    expect(tasks.filter.rules).toEqual([]);
    expect(tasks.views.map((v) => v.surface)).toEqual(['agenda', 'board', 'table']);
  });
  it('Inbox selects flagged objects only (bare captures never flagged are excluded)', () => {
    // `a` is flagged AND has props — must still appear (configure-then-file);
    // `b` is bare but was never flagged — must NOT appear.
    const flagged: AnnotoObject = { id: 'a', typeId: 'page', title: 'x', properties: { k: 'v' }, inbox: true, createdAt: '', updatedAt: '' };
    const bareUnflagged: AnnotoObject = { id: 'b', typeId: 'page', title: 'y', properties: {}, inbox: false, createdAt: '', updatedAt: '' };
    const data: EngineData = { objects: [flagged, bareUnflagged], blocks: [], tagsByObject: new Map() };
    const out = runCollection(byId('inbox').source, byId('inbox').filter, types, data, '2026-09-14');
    expect(out.map((r) => (r as AnnotoObject).id)).toEqual(['a']);
  });
});
