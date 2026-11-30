import { describe, it, expect } from 'vitest';
import { asTypeColor, TYPE_COLORS } from './typeColor';

describe('asTypeColor', () => {
  it('returns the value for a valid TypeColor', () => {
    expect(asTypeColor('red')).toBe('red');
    expect(asTypeColor('indigo')).toBe('indigo');
  });

  it('returns undefined for an unknown string', () => {
    expect(asTypeColor('bogus')).toBeUndefined();
    expect(asTypeColor('Red')).toBeUndefined(); // case-sensitive
  });

  it('returns undefined for null/empty', () => {
    expect(asTypeColor(null)).toBeUndefined();
    expect(asTypeColor(undefined)).toBeUndefined();
    expect(asTypeColor('')).toBeUndefined();
  });

  it('exposes the 10 palette hues', () => {
    expect(TYPE_COLORS).toHaveLength(10);
    expect(TYPE_COLORS).toContain('teal');
  });
});
