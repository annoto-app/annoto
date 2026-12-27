import { describe, it, expect } from 'vitest';
import { nextSort } from './columnSort';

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
});
