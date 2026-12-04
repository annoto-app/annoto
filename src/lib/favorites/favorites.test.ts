import { describe, it, expect } from 'vitest';
import { favoritesOf, appendPosition, planMove, dropIndex } from './favorites';
import type { AnnotoObject } from '../../types/domain';

function obj(id: string, favoritePosition: number | null = null): AnnotoObject {
  return { id, typeId: 't', title: id, properties: null, inbox: false, createdAt: '', updatedAt: '', favoritePosition };
}

describe('favoritesOf', () => {
  it('keeps only starred objects, in their saved order', () => {
    const list = favoritesOf([obj('a', 3), obj('b'), obj('c', 1), obj('d', 2)]);
    expect(list.map((o) => o.id)).toEqual(['c', 'd', 'a']);
  });

  it('returns an empty list when nothing is starred', () => {
    expect(favoritesOf([obj('a'), obj('b')])).toEqual([]);
  });
});

describe('appendPosition', () => {
  it('puts a new favorite after the last one', () => {
    expect(appendPosition([obj('a', 1), obj('b', 4)])).toBe(5);
  });

  it('starts at 1 when there are no favorites', () => {
    expect(appendPosition([])).toBe(1);
  });
});

describe('planMove', () => {
  const favs = [obj('a', 1), obj('b', 2), obj('c', 3)];

  it('moves an item up between its new neighbours with a single write', () => {
    expect(planMove(favs, 'c', 0)).toEqual([{ id: 'c', position: 0 }]);
    expect(planMove(favs, 'c', 1)).toEqual([{ id: 'c', position: 1.5 }]);
  });

  it('moves an item down past the last one', () => {
    expect(planMove(favs, 'a', 2)).toEqual([{ id: 'a', position: 4 }]);
    expect(planMove(favs, 'a', 1)).toEqual([{ id: 'a', position: 2.5 }]);
  });

  it('writes nothing when the item stays where it is or is unknown', () => {
    expect(planMove(favs, 'b', 1)).toEqual([]);
    expect(planMove(favs, 'zzz', 0)).toEqual([]);
  });

  it('clamps the target index into the list', () => {
    expect(planMove(favs, 'a', 99)).toEqual([{ id: 'a', position: 4 }]);
    expect(planMove(favs, 'c', -5)).toEqual([{ id: 'c', position: 0 }]);
  });

  it('renumbers every favorite when the neighbours are too close to split', () => {
    const tight = [obj('a', 1), obj('b', 1 + Number.EPSILON), obj('c', 3)];
    expect(planMove(tight, 'c', 1)).toEqual([
      { id: 'a', position: 1 },
      { id: 'c', position: 2 },
      { id: 'b', position: 3 },
    ]);
  });
});

describe('dropIndex', () => {
  it('maps a drop before or after a row to the moved list index', () => {
    expect(dropIndex(0, 2, true)).toBe(2); // first → after the last
    expect(dropIndex(2, 0, false)).toBe(0); // last → before the first
    expect(dropIndex(0, 2, false)).toBe(1); // first → before the last
    expect(dropIndex(2, 0, true)).toBe(1); // last → after the first
  });

  it('dropping next to itself keeps the item where it is', () => {
    expect(dropIndex(1, 1, false)).toBe(1);
    expect(dropIndex(1, 1, true)).toBe(1);
    expect(dropIndex(1, 0, true)).toBe(1);
    expect(dropIndex(1, 2, false)).toBe(1);
  });
});
