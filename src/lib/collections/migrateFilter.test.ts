import { describe, it, expect } from 'vitest';
import { mapOp, queryToFilterTree } from './migrateFilter';
import type { Query } from '../../types/domain';

const q = (over: Partial<Query>): Query => ({
  id: 'q', name: 'Q', typeIds: ['page'], matchMode: 'all', filters: [],
  viewMode: 'list', groupBy: null, ownerTypeId: null, createdAt: '', ...over,
});

describe('mapOp', () => {
  it('maps legacy PropertyOps to engine Ops', () => {
    expect(mapOp('equals')).toBe('is_text');
    expect(mapOp('labelEquals')).toBe('is');
    expect(mapOp('isChecked')).toBe('checked');
    expect(mapOp('includes')).toBe('has');
    expect(mapOp('gt')).toBe('gt');
  });
});

describe('queryToFilterTree', () => {
  const tagName = (id: string) => (id === 'tg1' ? 'launch' : id);

  it('wraps property + tag filters in an AND group (matchMode all)', () => {
    const tree = queryToFilterTree(q({
      filters: [
        { kind: 'property', propId: 'status', op: 'labelEquals', value: 'Todo' },
        { kind: 'tag', tagId: 'tg1' },
      ],
    }), tagName);
    expect(tree.op).toBe('and');
    expect(tree.rules.length).toBe(2);
    expect(tree.rules[0]).toMatchObject({ prop: 'status', cmp: 'is', value: 'Todo' });
    expect(tree.rules[1]).toMatchObject({ prop: 'tags', cmp: 'has', value: 'launch' });
    expect((tree.rules[0] as any).id).toBeTruthy(); // withIds applied
  });

  it('matchMode any -> OR', () => {
    const tree = queryToFilterTree(q({ matchMode: 'any', filters: [{ kind: 'property', propId: 'x', op: 'contains', value: 'y' }] }), tagName);
    expect(tree.op).toBe('or');
  });

  it('drops collection and inbox filters', () => {
    const tree = queryToFilterTree(q({
      filters: [
        { kind: 'inbox' },
        { kind: 'collection', collectionId: 'c1' },
        { kind: 'property', propId: 'rank', op: 'gt', value: '3' },
      ],
    }), tagName);
    expect(tree.rules.length).toBe(1);
    expect(tree.rules[0]).toMatchObject({ prop: 'rank', cmp: 'gt', value: '3' });
  });

  it('empty filters -> empty AND group (matches everything)', () => {
    const tree = queryToFilterTree(q({ filters: [] }), tagName);
    expect(tree.op).toBe('and');
    expect(tree.rules).toEqual([]);
  });
});
