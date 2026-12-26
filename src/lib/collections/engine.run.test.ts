import { describe, it, expect } from 'vitest';
import { evalTree, runCollection, sortRows, sourceRows } from './engine';
import { propRegistry } from './registry';
import type { AnnotoObject, ObjectType } from '../../types/domain';
import type { EngineData, FilterTree, SourceDef } from './types';

const page: ObjectType = {
  id: 'page', name: 'Page', icon: null, color: null, isBuiltin: true,
  properties: [{ id: 'status', name: 'Status', kind: 'label', choices: ['Todo', 'Done'] }],
  createdAt: '', updatedAt: '',
};
const mk = (id: string, status: string, title = id): AnnotoObject => ({
  id, typeId: 'page', title, properties: status ? { status } : {}, inbox: false,
  createdAt: '2026-09-0' + id.slice(-1), updatedAt: '',
});
const objs = [mk('o1', 'Todo', 'Beta'), mk('o2', 'Done', 'Alpha'), mk('o3', '', 'Gamma')];
const src: SourceDef = { entity: 'object', typeIds: ['page'] };
const data: EngineData = { objects: objs, blocks: [], tagsByObject: new Map() };
const reg = propRegistry(src, [page]);
const TODAY = '2026-09-14';

describe('captures still in the Inbox', () => {
  const withCapture: EngineData = { ...data, objects: [...objs, { ...mk('o4', '', 'A thought'), inbox: true }] };
  const titles = (filter: FilterTree) => runCollection({ entity: 'object', typeIds: 'any' }, filter, [page], withCapture, TODAY).map((r) => r.title);

  it('stay out of a collection until they are filed', () => {
    expect(titles({ id: 'g', op: 'and', rules: [] })).toEqual(['Beta', 'Alpha', 'Gamma']);
  });

  it('come in when a rule asks about the Inbox, at any depth', () => {
    expect(titles({ id: 'g', op: 'and', rules: [{ id: 'n', op: 'or', rules: [{ id: 'r', prop: 'inbox', cmp: 'checked' }] }] })).toEqual(['A thought']);
  });
});

describe('evalTree', () => {
  it('AND requires all rules', () => {
    const t: FilterTree = { id: 'g', op: 'and', rules: [
      { id: 'r1', prop: 'type', cmp: 'is', value: 'page' },
      { id: 'r2', prop: 'status', cmp: 'is', value: 'Todo' },
    ] };
    expect(evalTree(t, objs[0], reg, 'object', data, TODAY)).toBe(true);
    expect(evalTree(t, objs[1], reg, 'object', data, TODAY)).toBe(false);
  });
  it('OR requires any; empty group is true', () => {
    const t: FilterTree = { id: 'g', op: 'or', rules: [
      { id: 'r1', prop: 'status', cmp: 'is', value: 'Todo' },
      { id: 'r2', prop: 'status', cmp: 'empty' },
    ] };
    expect(evalTree(t, objs[2], reg, 'object', data, TODAY)).toBe(true); // empty status
    expect(evalTree({ id: 'g', op: 'and', rules: [] }, objs[0], reg, 'object', data, TODAY)).toBe(true);
  });
  it('nested groups', () => {
    const t: FilterTree = { id: 'g', op: 'and', rules: [
      { id: 'r1', prop: 'type', cmp: 'is', value: 'page' },
      { id: 'g2', op: 'or', rules: [
        { id: 'r2', prop: 'status', cmp: 'is', value: 'Todo' },
        { id: 'r3', prop: 'status', cmp: 'is', value: 'Done' },
      ] },
    ] };
    expect(runCollection(src, t, [page], data, TODAY).map((r) => r.id)).toEqual(['o1', 'o2']);
  });
});

describe('sourceRows', () => {
  it('object source filters by typeIds; "any" returns all', () => {
    expect(sourceRows({ entity: 'object', typeIds: ['page'] }, data).length).toBe(3);
    expect(sourceRows({ entity: 'object', typeIds: 'any' }, data).length).toBe(3);
  });
  it('block source returns blocks', () => {
    const bd: EngineData = { objects: [], blocks: [{ id: 'b', entity: 'block', objectId: 'o', title: '', state: 'open', checked: false, due: null, parent: '', parentTypeId: '', tags: [], created: null }], tagsByObject: new Map() };
    expect(sourceRows({ entity: 'block' }, bd).length).toBe(1);
  });
});

describe('sortRows', () => {
  it('sorts by title asc/desc using the registry', () => {
    const asc = sortRows(objs, [{ prop: 'title', dir: 'asc' }], reg).map((r) => (r as AnnotoObject).title);
    expect(asc).toEqual(['Alpha', 'Beta', 'Gamma']);
    const desc = sortRows(objs, [{ prop: 'title', dir: 'desc' }], reg).map((r) => (r as AnnotoObject).title);
    expect(desc).toEqual(['Gamma', 'Beta', 'Alpha']);
  });
  it('multi-level: status asc then title asc', () => {
    const out = sortRows(objs, [{ prop: 'status', dir: 'asc' }, { prop: 'title', dir: 'asc' }], reg)
      .map((r) => (r as AnnotoObject).id);
    // 'Done' (o2) < 'Todo' (o1); without a status (o3), last
    expect(out).toEqual(['o2', 'o1', 'o3']);
    expect(sortRows(objs, [{ prop: 'status', dir: 'desc' }], reg).map((r) => r.id)).toEqual(['o1', 'o2', 'o3']);
  });
});
