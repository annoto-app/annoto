import { describe, it, expect } from 'vitest';
import { propRegistry, defaultValue, defaultRule } from './registry';
import type { ObjectType } from '../../types/domain';
import type { PropMeta } from './types';

const page: ObjectType = {
  id: 'page', name: 'Page', icon: null, color: null, isBuiltin: true,
  properties: [
    { id: 'status', name: 'Status', kind: 'label', choices: ['Todo', 'Done'] },
    { id: 'rank', name: 'Rank', kind: 'number' },
  ],
  createdAt: '', updatedAt: '',
};
const book: ObjectType = {
  id: 'book', name: 'Book', icon: null, color: null, isBuiltin: false,
  properties: [{ id: 'status2', name: 'Status', kind: 'label', choices: ['Unread'] }],
  createdAt: '', updatedAt: '',
};

describe('propRegistry — object source', () => {
  it("includes built-in pseudo-props + the single type's real props", () => {
    const reg = propRegistry({ entity: 'object', typeIds: ['page'] }, [page]);
    expect(reg.type.isType).toBe(true);
    expect(reg.type.options).toEqual(['page']);
    expect(reg.title.kind).toBe('text');
    expect(reg.tags.kind).toBe('tags');
    expect(reg.created.kind).toBe('date');
    expect(reg.status.kind).toBe('label');
    expect(reg.status.options).toEqual(['Todo', 'Done']);
    expect(reg.rank.kind).toBe('number');
  });

  it('cross-type union dedupes same name+kind (unionDefs)', () => {
    const reg = propRegistry({ entity: 'object', typeIds: ['page', 'book'] }, [page, book]);
    // 'status' (page) wins; 'status2' (book) is the same name+kind so it is NOT added
    expect(reg.status).toBeDefined();
    expect(reg.status2).toBeUndefined();
    expect(reg.type.options).toEqual(['page', 'book']);
  });

  it('"any" types yields built-ins + the union over all types', () => {
    const reg = propRegistry({ entity: 'object', typeIds: 'any' }, [page, book]);
    expect(reg.type.options).toEqual(['page', 'book']);
    expect(reg.status.kind).toBe('label');
  });
});

describe('propRegistry — block source', () => {
  it('exposes the block pseudo-props', () => {
    const reg = propRegistry({ entity: 'block' }, [page]);
    expect(Object.keys(reg).sort()).toEqual(
      ['checked', 'created', 'due', 'parent', 'state', 'tags', 'title'].sort(),
    );
    expect(reg.state.kind).toBe('checkbox');
    expect(reg.parent.kind).toBe('relation');
  });
});

describe('defaultRule / defaultValue', () => {
  it('object source defaults to a type rule', () => {
    expect(defaultRule({ entity: 'object', typeIds: ['page'] }, [page]).prop).toBe('type');
  });
  it('block source defaults to a state rule (unchecked)', () => {
    const r = defaultRule({ entity: 'block' }, [page]);
    expect(r.prop).toBe('state');
    expect(r.cmp).toBe('unchecked');
  });
  it('defaultValue: select->first option, between->[lo,hi], valueless->undefined', () => {
    const sel: PropMeta = { id: 'status', label: 'Status', kind: 'label', options: ['Todo', 'Done'] };
    expect(defaultValue(sel, 'is')).toBe('Todo');
    expect(defaultValue(sel, 'any')).toEqual(['Todo']);
    expect(defaultValue({ id: 'rank', label: 'Rank', kind: 'number' }, 'between')).toEqual([0, 100]);
    expect(defaultValue(sel, 'empty')).toBeUndefined();
  });
});
