import { describe, it, expect } from 'vitest';
import { isGroup, withIds, patchNode, dropNode, addToGroup, countRules } from './treeOps';
import type { Group } from './types';

const tree = (): Group => ({
  op: 'and',
  rules: [
    { prop: 'type', cmp: 'is', value: 'page' } as any,
    { op: 'or', rules: [{ prop: 'tags', cmp: 'has', value: 'x' } as any] } as any,
  ],
} as unknown as Group);

describe('treeOps', () => {
  it('isGroup distinguishes groups from rules', () => {
    expect(isGroup({ op: 'and', rules: [] } as unknown as Group)).toBe(true);
    expect(isGroup({ id: 'r', prop: 'type', cmp: 'is' } as any)).toBe(false);
  });

  it('withIds assigns deterministic ids and is idempotent in shape', () => {
    const a = withIds(tree());
    expect(a.id).toBe('n1');
    expect((a.rules[0] as any).id).toBe('n2');
    expect((a.rules[1] as any).id).toBe('n3');
    expect(((a.rules[1] as any).rules[0]).id).toBe('n4');
    const b = withIds(a); // already has ids -> kept
    expect(b.id).toBe('n1');
  });

  it('patchNode returns a new tree with the node updated; original untouched', () => {
    const a = withIds(tree());
    const b = patchNode(a, 'n1', { op: 'or' });
    expect(b.op).toBe('or');
    expect(a.op).toBe('and'); // immutable
  });

  it('addToGroup appends a child to the target group', () => {
    const a = withIds(tree());
    const b = addToGroup(a, 'n1', { prop: 'title', cmp: 'contains', value: 'q' } as any);
    expect(b.rules.length).toBe(3);
    expect(a.rules.length).toBe(2);
  });

  it('addToGroup does not recurse infinitely when the child id collides with the target', () => {
    const a: Group = { id: 'g', op: 'and', rules: [] };
    const child: Group = { id: 'g', op: 'or', rules: [] }; // same id as the target group
    const b = addToGroup(a, 'g', child);
    expect(b.rules.length).toBe(1);
    expect(b.rules[0]).toBe(child); // appended as-is, never re-walked into itself
  });

  it('dropNode removes a node by id at any depth', () => {
    const a = withIds(tree());
    const b = dropNode(a, 'n4'); // the inner rule
    expect(((b.rules[1] as any).rules).length).toBe(0);
  });

  it('countRules counts leaf predicates only', () => {
    expect(countRules(withIds(tree()))).toBe(2);
  });

  it('withIds assigns fresh ids to nodes whose id is the empty string', () => {
    const seeded = { id: '', op: 'and', rules: [
      { id: '', prop: 'type', cmp: 'is', value: 'page' },
      { id: '', op: 'or', rules: [{ id: '', prop: 'tags', cmp: 'has', value: 'x' }] },
    ] } as any;
    const a = withIds(seeded);
    expect(a.id).toBe('n1');
    expect((a.rules[0] as any).id).toBe('n2');
    expect((a.rules[1] as any).id).toBe('n3');
    expect(((a.rules[1] as any).rules[0]).id).toBe('n4');
  });
});
