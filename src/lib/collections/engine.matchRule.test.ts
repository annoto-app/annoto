import { describe, it, expect } from 'vitest';
import { matchRule } from './engine';
import { propRegistry } from './registry';
import type { AnnotoObject, ObjectType } from '../../types/domain';
import type { BlockRow, EngineData, Rule, SourceDef } from './types';

const page: ObjectType = {
  id: 'page', name: 'Page', icon: null, color: null, isBuiltin: true,
  properties: [
    { id: 'status', name: 'Status', kind: 'label', choices: ['Todo', 'Done'] },
    { id: 'rank', name: 'Rank', kind: 'number' },
    { id: 'rel', name: 'Project', kind: 'object' },
  ],
  createdAt: '', updatedAt: '',
};
const obj = (p: Record<string, unknown>, extra: Partial<AnnotoObject> = {}): AnnotoObject => ({
  id: 'o1', typeId: 'page', title: 'Hello world', properties: p, inbox: false,
  createdAt: '2026-09-01', updatedAt: '2026-09-05', ...extra,
});
const objSrc: SourceDef = { entity: 'object', typeIds: ['page'] };
const reg = propRegistry(objSrc, [page]);
const data: EngineData = { objects: [], blocks: [], tagsByObject: new Map([['o1', ['launch', 'q3']]]) };
const TODAY = '2026-09-14';
const m = (rule: Omit<Rule, 'id'>, o: AnnotoObject, e: SourceDef = objSrc, d = data) =>
  matchRule({ id: 'r', ...rule }, o as any, propRegistry(e, [page]), e.entity, d, TODAY);

describe('matchRule — object props', () => {
  it('type is / is_not', () => {
    expect(m({ prop: 'type', cmp: 'is', value: 'page' }, obj({}))).toBe(true);
    expect(m({ prop: 'type', cmp: 'is_not', value: 'page' }, obj({}))).toBe(false);
  });
  it('title contains / starts (case-insensitive)', () => {
    expect(m({ prop: 'title', cmp: 'contains', value: 'WORLD' }, obj({}))).toBe(true);
    expect(m({ prop: 'title', cmp: 'starts', value: 'hel' }, obj({}))).toBe(true);
  });
  it('label is + universal empty/nempty', () => {
    expect(m({ prop: 'status', cmp: 'is', value: 'Todo' }, obj({ status: 'Todo' }))).toBe(true);
    expect(m({ prop: 'status', cmp: 'empty' }, obj({}))).toBe(true);
    expect(m({ prop: 'status', cmp: 'nempty' }, obj({ status: 'Done' }))).toBe(true);
    expect(m({ prop: 'status', cmp: 'any', value: ['Done', 'Todo'] }, obj({ status: 'Todo' }))).toBe(true);
    expect(m({ prop: 'status', cmp: 'none', value: ['Done'] }, obj({ status: 'Todo' }))).toBe(true);
  });
  it('number eq/gt/between/empty', () => {
    expect(m({ prop: 'rank', cmp: 'gt', value: 5 }, obj({ rank: 10 }))).toBe(true);
    expect(m({ prop: 'rank', cmp: 'between', value: [5, 15] }, obj({ rank: 10 }))).toBe(true);
    expect(m({ prop: 'rank', cmp: 'empty' }, obj({}))).toBe(true);
  });
  it('object relation has/nhas (array membership)', () => {
    expect(m({ prop: 'rel', cmp: 'has', value: 'x' }, obj({ rel: ['x', 'y'] }))).toBe(true);
    expect(m({ prop: 'rel', cmp: 'nhas', value: 'z' }, obj({ rel: ['x'] }))).toBe(true);
  });
  it('tags (join) has / empty via tagsByObject', () => {
    expect(m({ prop: 'tags', cmp: 'has', value: 'launch' }, obj({}))).toBe(true);
    const empty: EngineData = { objects: [], blocks: [], tagsByObject: new Map() };
    expect(matchRule({ id: 'r', prop: 'tags', cmp: 'empty' }, obj({}) as any, reg, 'object', empty, TODAY)).toBe(true);
  });
});

describe('matchRule — relative dates', () => {
  const withDue = (d: string | null) => obj(d ? { due: d } : {});
  const pageDue: ObjectType = { ...page, properties: [{ id: 'due', name: 'Due', kind: 'date' }] };
  const r = (cmp: any, value?: any) => (o: AnnotoObject) =>
    matchRule({ id: 'r', prop: 'due', cmp, value }, o as any, propRegistry(objSrc, [pageDue]), 'object', data, TODAY);
  it('overdue / today / week / next7', () => {
    expect(r('overdue')(withDue('2026-09-10'))).toBe(true);
    expect(r('today')(withDue('2026-09-14'))).toBe(true);
    expect(r('week')(withDue('2026-09-18'))).toBe(true);   // within today..+6
    expect(r('week')(withDue('2026-09-25'))).toBe(false);
    expect(r('next7')(withDue('2026-09-20'))).toBe(true);
    expect(r('next7')(withDue('2026-09-21'))).toBe(true);   // +7 upper bound is inclusive
    expect(r('next7')(withDue('2026-09-22'))).toBe(false);  // beyond +7
    expect(r('empty')(withDue(null))).toBe(true);
  });
});

describe('matchRule — block source', () => {
  const block: BlockRow = {
    id: 'b1', entity: 'block', objectId: 'o9', title: 'Call venue', state: 'doing',
    checked: false, due: '2026-09-10', parent: 'Daily', parentTypeId: 'daily', tags: ['waiting'], created: null,
  };
  const bd: EngineData = { objects: [], blocks: [block], tagsByObject: new Map() };
  const bm = (rule: Omit<Rule, 'id'>) =>
    matchRule({ id: 'r', ...rule }, block as any, propRegistry({ entity: 'block' }, []), 'block', bd, TODAY);
  it('state unchecked matches open+doing; checked matches done', () => {
    expect(bm({ prop: 'state', cmp: 'unchecked' })).toBe(true);
    expect(bm({ prop: 'state', cmp: 'checked' })).toBe(false);
    expect(bm({ prop: 'state', cmp: 'stateIs', value: 'doing' })).toBe(true);
  });
  it('block tags + parent + due read flat fields', () => {
    expect(bm({ prop: 'tags', cmp: 'has', value: 'waiting' })).toBe(true);
    expect(bm({ prop: 'parent', cmp: 'is', value: 'Daily' })).toBe(true);
    expect(bm({ prop: 'due', cmp: 'overdue' })).toBe(true);
  });
});

describe('matchRule — unknown prop is lenient', () => {
  it('returns true for a prop missing from the registry', () => {
    expect(m({ prop: 'ghost', cmp: 'is', value: 'x' }, obj({}))).toBe(true);
  });
});
