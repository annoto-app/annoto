import { describe, it, expect } from 'vitest';
import { resolveSelfTree, SELF, SELF_TITLE, isSelfValue } from './selfFilter';
import type { FilterTree } from './types';

const tree: FilterTree = {
  id: 'g', op: 'and', rules: [
    { id: 'r1', prop: 'owner', cmp: 'has', value: SELF },
    { id: 'g2', op: 'or', rules: [
      { id: 'r2', prop: 'title', cmp: 'is_text', value: SELF_TITLE },
      { id: 'r3', prop: 'status', cmp: 'is', value: 'open' },
    ] },
  ],
};

describe('resolveSelfTree', () => {
  it('replaces $self / $self.title with the current id / title at any depth', () => {
    const out = resolveSelfTree(tree, { id: 'obj-1', title: 'Roadmap' });
    expect((out.rules[0] as { value: unknown }).value).toBe('obj-1');
    const nested = out.rules[1] as FilterTree;
    expect((nested.rules[0] as { value: unknown }).value).toBe('Roadmap');
    expect((nested.rules[1] as { value: unknown }).value).toBe('open'); // untouched
  });

  it('resolves sentinels to empty string when there is no current object', () => {
    const out = resolveSelfTree(tree, null);
    expect((out.rules[0] as { value: unknown }).value).toBe('');
  });

  it('is pure — does not mutate the input tree', () => {
    resolveSelfTree(tree, { id: 'x', title: 'y' });
    expect((tree.rules[0] as { value: unknown }).value).toBe(SELF);
  });

  it('isSelfValue recognises the sentinels', () => {
    expect(isSelfValue(SELF)).toBe(true);
    expect(isSelfValue(SELF_TITLE)).toBe(true);
    expect(isSelfValue('open')).toBe(false);
  });
});
