import { describe, it, expect } from 'vitest';
import { positionBetween } from './position';

describe('positionBetween', () => {
  it('returns 1 for the first item (no neighbors)', () => {
    expect(positionBetween(null, null)).toBe(1);
  });
  it('appends after a block (no following sibling)', () => {
    expect(positionBetween(5, null)).toBe(6);
  });
  it('prepends before the first block', () => {
    expect(positionBetween(null, 5)).toBe(4);
  });
  it('inserts halfway between two blocks', () => {
    expect(positionBetween(2, 4)).toBe(3);
  });
  it('returns null when the midpoint collapses onto a neighbor (float floor)', () => {
    // Adjacent doubles: their midpoint rounds back to `before`, so there is no
    // representable value strictly between them — the caller must renumber.
    expect(positionBetween(1, 1 + Number.EPSILON)).toBeNull();
  });
});
