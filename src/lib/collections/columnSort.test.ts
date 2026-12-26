import { describe, it, expect } from 'vitest';
import { nextSort, type SortLevel } from './columnSort';

describe('nextSort', () => {
  it('goes up, down, then back to no sort', () => {
    const up = nextSort([], 'due');
    expect(up).toEqual([{ prop: 'due', dir: 'asc' }]);
    const down = nextSort(up, 'due');
    expect(down).toEqual([{ prop: 'due', dir: 'desc' }]);
    expect(nextSort(down, 'due')).toEqual([]);
  });
  it('another column starts over, and takes the place of several levels', () => {
    expect(nextSort([{ prop: 'due', dir: 'desc' }], 'title')).toEqual([{ prop: 'title', dir: 'asc' }]);
    expect(nextSort([{ prop: 'due', dir: 'asc' }, { prop: 'title', dir: 'asc' }], 'due')).toEqual([{ prop: 'due', dir: 'asc' }]);
  });
  it('with a sort to fall back on, its own column still turns both ways', () => {
    const rest: SortLevel[] = [{ prop: 'updated', dir: 'desc' }];
    expect(nextSort(rest, 'updated', rest)).toEqual([{ prop: 'updated', dir: 'asc' }]);
    expect(nextSort([{ prop: 'updated', dir: 'asc' }], 'updated', rest)).toEqual(rest);
    expect(nextSort([{ prop: 'title', dir: 'desc' }], 'title', rest)).toEqual(rest);
  });
});
