import { describe, it, expect } from 'vitest';
import { PROPERTY_KINDS, parseChoices, serializeChoices, validatePropertyDef } from './propertyKinds';

describe('propertyKinds', () => {
  it('lists all six kinds with labels', () => {
    expect(PROPERTY_KINDS.map((k) => k.kind)).toEqual(['text', 'number', 'date', 'checkbox', 'label', 'object']);
    expect(PROPERTY_KINDS.every((k) => k.label.length > 0)).toBe(true);
  });

  it('parseChoices trims, drops empties, dedupes', () => {
    expect(parseChoices('a, b ,, a , c')).toEqual(['a', 'b', 'c']);
    expect(parseChoices('')).toEqual([]);
  });

  it('serializeChoices joins with ", "', () => {
    expect(serializeChoices(['a', 'b'])).toBe('a, b');
    expect(serializeChoices(undefined)).toBe('');
  });

  it('validatePropertyDef rejects empty name and bad kind', () => {
    expect(validatePropertyDef({ id: '1', name: '', kind: 'text' })).toMatch(/name/i);
    expect(validatePropertyDef({ id: '1', name: 'X', kind: 'bogus' as never })).toMatch(/kind/i);
    expect(validatePropertyDef({ id: '1', name: 'X', kind: 'text' })).toBeNull();
  });

  it('registers the object kind and validates it', () => {
    expect(PROPERTY_KINDS.some((k) => k.kind === 'object')).toBe(true);
    expect(validatePropertyDef({ id: 'p', name: 'People', kind: 'object' })).toBeNull();
  });
});
