import { describe, expect, it } from 'vitest';
import { NEAR, nearEnough, relatedness, SHARED_ENOUGH } from './rank';

const near = (...scores: number[]) => scores.map((score, i) => ({ objectId: String(i), score, pieces: [0] }));

describe('ranking', () => {
  it('lists what is near, and drops what is much further than the nearest', () => {
    expect(nearEnough(near(0.55, 0.5, 0.4, NEAR)).map((n) => n.score)).toEqual([0.55, 0.5]);
    expect(nearEnough(near(NEAR + 0.02, NEAR, NEAR - 0.01)).length).toBe(2);
    expect(nearEnough(near(NEAR - 0.01))).toEqual([]);
    expect(nearEnough([])).toEqual([]);
  });

  it('relates two notes by the rare words they share and by how alike they read, neither being enough alone', () => {
    expect(relatedness(0, 0.35)).toBe(0);
    expect(relatedness(1, 0.35)).toBeCloseTo(0.45);
    expect(relatedness(0, 0.45)).toBeCloseTo(0.45);
    expect(relatedness(3, 0.1)).toBe(0); // they share words and are about different things
    expect(relatedness(9, 0.2)).toBeCloseTo(0.5); // so many count, no more
    expect(relatedness(0, 0.35, true)).toBeCloseTo(0.35); // each the other's nearest
    expect(relatedness(0, 0.25, true)).toBe(0);
  });

  it('goes by the words alone when search by meaning can’t tell', () => {
    expect(relatedness(SHARED_ENOUGH)).toBe(SHARED_ENOUGH);
    expect(relatedness(SHARED_ENOUGH - 0.1)).toBe(0);
  });
});
