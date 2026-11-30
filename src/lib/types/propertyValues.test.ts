import { describe, it, expect } from 'vitest';
import { coerceValue, getValue, setValueInMap } from './propertyValues';

describe('propertyValues', () => {
  it('coerceValue: number parses, empty/invalid → null', () => {
    expect(coerceValue('number', '42')).toBe(42);
    expect(coerceValue('number', 7)).toBe(7);
    expect(coerceValue('number', '')).toBeNull();
    expect(coerceValue('number', 'abc')).toBeNull();
  });

  it('coerceValue: checkbox → boolean (legacy — superseded by tri-state)', () => {
    // These now return TaskState strings, not booleans.
    expect(coerceValue('checkbox', true)).toBe('done');
    expect(coerceValue('checkbox', false)).toBe('open');
  });

  it('checkbox coerces booleans and passes states', () => {
    expect(coerceValue('checkbox', true)).toBe('done');
    expect(coerceValue('checkbox', false)).toBe('open');
    expect(coerceValue('checkbox', 'doing')).toBe('doing');
    expect(coerceValue('checkbox', 'done')).toBe('done');
    expect(coerceValue('checkbox', 'open')).toBe('open');
  });

  // #35 — false (explicitly unchecked) vs unset (never set) must be distinguishable.
  it('checkbox distinguishes the three states: checked / explicit-unchecked / unset', () => {
    // checked
    expect(coerceValue('checkbox', true)).toBe('done');
    expect(coerceValue('checkbox', 'done')).toBe('done');
    // explicit unchecked (legacy boolean false → open is a SET value, not null)
    expect(coerceValue('checkbox', false)).toBe('open');
    expect(coerceValue('checkbox', 'open')).toBe('open');
    // unset — never set / cleared → null (distinct from explicit false)
    expect(coerceValue('checkbox', undefined)).toBeNull();
    expect(coerceValue('checkbox', null)).toBeNull();
    // invalid junk is treated as unset, not as a silent 'open'
    expect(coerceValue('checkbox', 'junk')).toBeNull();
  });

  it('setValueInMap persists state strings including open (truthy, real value)', () => {
    // 'open' is a real value (SET differs from unset), must not be dropped
    expect(setValueInMap(null, 'p1', 'open')).toEqual({ p1: 'open' });
    expect(setValueInMap(null, 'p1', 'doing')).toEqual({ p1: 'doing' });
    expect(setValueInMap(null, 'p1', 'done')).toEqual({ p1: 'done' });
  });

  it('coerceValue: text/date/label → string', () => {
    expect(coerceValue('text', 'hi')).toBe('hi');
    expect(coerceValue('date', '2026-06-06')).toBe('2026-06-06');
    expect(coerceValue('label', 'Sci-Fi')).toBe('Sci-Fi');
    expect(coerceValue('text', null)).toBe('');
  });

  it('getValue reads from the map or returns undefined', () => {
    expect(getValue({ p1: 'x' }, 'p1')).toBe('x');
    expect(getValue({ p1: 'x' }, 'nope')).toBeUndefined();
    expect(getValue(null, 'p1')).toBeUndefined();
  });

  it('setValueInMap sets immutably and removes on null/empty', () => {
    const a = setValueInMap(null, 'p1', 'x');
    expect(a).toEqual({ p1: 'x' });
    const b = setValueInMap({ p1: 'x', p2: 1 }, 'p2', 2);
    expect(b).toEqual({ p1: 'x', p2: 2 });
    expect(setValueInMap({ p1: 'x' }, 'p1', '')).toEqual({});
    expect(setValueInMap({ p1: 'x' }, 'p1', null)).toEqual({});
    expect(setValueInMap({}, 'p1', false)).toEqual({ p1: false });
  });

  it('setValueInMap does not mutate the input', () => {
    const input = { p1: 'x' };
    setValueInMap(input, 'p2', 'y');
    expect(input).toEqual({ p1: 'x' });
  });

  it('coerceValue: object filters to a string array; non-array → []', () => {
    expect(coerceValue('object', ['a', 'b'])).toEqual(['a', 'b']);
    expect(coerceValue('object', ['a', 1, null, 'b'])).toEqual(['a', 'b']);
    expect(coerceValue('object', 'x')).toEqual([]);
    expect(coerceValue('object', null)).toEqual([]);
  });

  it('setValueInMap stores a non-empty array and clears on an empty array', () => {
    expect(setValueInMap(null, 'p1', ['a'])).toEqual({ p1: ['a'] });
    expect(setValueInMap({ p1: ['a'] }, 'p1', [])).toEqual({});
    // unrelated keys preserved
    expect(setValueInMap({ p0: 'x', p1: ['a'] }, 'p1', [])).toEqual({ p0: 'x' });
  });
});
