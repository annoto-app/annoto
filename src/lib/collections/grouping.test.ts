import { describe, it, expect } from 'vitest';
import { groupOne, groupTree } from './grouping';
import { propRegistry } from './registry';
import type { AnnotoObject, ObjectType } from '../../types/domain';
import type { EngineData, SourceDef } from './types';

const page: ObjectType = {
  id: 'page', name: 'Page', icon: null, color: null, isBuiltin: true,
  properties: [{ id: 'status', name: 'Status', kind: 'label', choices: ['Todo', 'Done'] }],
  createdAt: '', updatedAt: '',
};
const mk = (id: string, status: string, _tags: string[]): AnnotoObject => ({
  id, typeId: 'page', title: id, properties: status ? { status } : {}, inbox: false, createdAt: '', updatedAt: '',
});
const objs = [mk('o1', 'Todo', ['a']), mk('o2', 'Done', ['a', 'b']), mk('o3', '', [])];
const src: SourceDef = { entity: 'object', typeIds: ['page'] };
const reg = propRegistry(src, [page]);
const data: EngineData = {
  objects: objs, blocks: [],
  tagsByObject: new Map([['o1', ['a']], ['o2', ['a', 'b']], ['o3', []]]),
};

describe('groupOne — scalar', () => {
  it('groups by status; empty under "—"', () => {
    const g = groupOne(objs, 'status', reg, 'object', data);
    const byKey = Object.fromEntries(g.map((s) => [s.key, s.rows.map((r) => (r as AnnotoObject).id)]));
    expect(byKey['Todo']).toEqual(['o1']);
    expect(byKey['Done']).toEqual(['o2']);
    expect(byKey['—']).toEqual(['o3']);
  });
});

describe('groupOne — multi (tags) duplicates rows', () => {
  it('o2 appears under both a and b; o3 under "—"', () => {
    const g = groupOne(objs, 'tags', reg, 'object', data);
    const byKey = Object.fromEntries(g.map((s) => [s.key, s.rows.map((r) => (r as AnnotoObject).id)]));
    expect(byKey['a']).toEqual(['o1', 'o2']);
    expect(byKey['b']).toEqual(['o2']);
    expect(byKey['—']).toEqual(['o3']);
  });
});

describe('groupTree — nested', () => {
  it('status -> tags two levels', () => {
    const tree = groupTree(objs, ['status', 'tags'], reg, 'object', data);
    const todo = tree.find((n) => n.key === 'Todo')!;
    expect(todo.rows).toBeNull();
    expect(todo.children!.map((c) => c.key)).toEqual(['a']);
    expect(todo.children![0].rows!.map((r) => (r as AnnotoObject).id)).toEqual(['o1']);
  });
});
