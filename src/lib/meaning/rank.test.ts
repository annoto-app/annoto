import { describe, expect, it } from 'vitest';
import { fuse, NEAR, nearEnough } from './rank';

const near = (...scores: number[]) => scores.map((score, i) => ({ objectId: String(i), score, pieces: [0] }));

describe('ranking', () => {
  it('lists what is near, and drops what is much further than the nearest', () => {
    expect(nearEnough(near(0.55, 0.5, 0.4, NEAR)).map((n) => n.score)).toEqual([0.55, 0.5]);
    expect(nearEnough(near(NEAR + 0.02, NEAR, NEAR - 0.01)).length).toBe(2);
    expect(nearEnough(near(NEAR - 0.01))).toEqual([]);
    expect(nearEnough([])).toEqual([]);
  });

  it('puts a note both searches found first, then two by meaning for one by words', () => {
    expect(fuse(['a', 'b', 'c', 'd'], ['x', 'y', 'c'])).toEqual(['c', 'a', 'b', 'x', 'd', 'y']);
  });

  it('keeps the order of one list alone', () => {
    expect(fuse([], ['x', 'y', 'z'])).toEqual(['x', 'y', 'z']);
    expect(fuse(['a', 'b'], [])).toEqual(['a', 'b']);
  });
});
