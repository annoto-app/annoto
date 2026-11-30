import { describe, it, expect } from 'vitest';
import { opsForKind, opNeedsValue, opLabel } from './ops';

const ops = (k: Parameters<typeof opsForKind>[0]) => opsForKind(k).map((o) => o.op);

describe('opsForKind', () => {
  it('label/select ops, plus universal empty', () => {
    expect(ops('label')).toEqual(['is', 'is_not', 'any', 'none', 'empty', 'nempty']);
  });
  it('tags & object are multi with empty', () => {
    expect(ops('tags')).toEqual(['has', 'nhas', 'empty', 'nempty']);
    expect(ops('object')).toEqual(['has', 'nhas', 'empty', 'nempty']);
  });
  it('relation is select-like', () => {
    expect(ops('relation')).toEqual(['is', 'is_not', 'any', 'none', 'empty', 'nempty']);
  });
  it('number ops', () => {
    expect(ops('number')).toEqual(['eq', 'gt', 'lt', 'between', 'empty', 'nempty']);
  });
  it('date ops include relative + empty', () => {
    expect(ops('date')).toEqual(
      ['dateEq', 'before', 'after', 'overdue', 'today', 'week', 'next7', 'empty', 'nempty'],
    );
  });
  it('checkbox is three-state', () => {
    expect(ops('checkbox')).toEqual(['checked', 'unchecked', 'stateIs']);
  });
  it('text ops', () => {
    expect(ops('text')).toEqual(['contains', 'is_text', 'starts', 'empty']);
  });
});

describe('opNeedsValue', () => {
  it('valueless ops need no value', () => {
    for (const op of ['empty', 'nempty', 'overdue', 'today', 'week', 'next7', 'checked', 'unchecked'] as const) {
      expect(opNeedsValue(op)).toBe(false);
    }
  });
  it('value-bearing ops need a value', () => {
    for (const op of ['is', 'has', 'eq', 'between', 'before', 'contains', 'stateIs'] as const) {
      expect(opNeedsValue(op)).toBe(true);
    }
  });
});

describe('opLabel', () => {
  it('maps to human labels', () => {
    expect(opLabel('is')).toBe('is');
    expect(opLabel('is_not')).toBe('is not');
    expect(opLabel('nempty')).toBe('is not empty');
    expect(opLabel('next7')).toBe('within 7 days');
  });
});
