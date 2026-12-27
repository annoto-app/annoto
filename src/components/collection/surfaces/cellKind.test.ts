import { describe, expect, it } from 'vitest';
import type { Row } from '../../../lib/collections/types';
import type { PropertyDef } from '../../../types/domain';
import { cellKind } from './cellKind';

const object = { id: 'o', typeId: 't', title: 'Deep Work', properties: null } as unknown as Row;
const todo = { id: 'b', entity: 'block', title: 'Buy stamps' } as unknown as Row;
const def = (kind: PropertyDef['kind']) => ({ id: 'p', name: 'P', kind }) as PropertyDef;

describe('cellKind', () => {
  it('writes an object in its title and its own properties', () => {
    expect(cellKind(object, 'title', undefined)).toBe('text');
    expect(cellKind(object, 'p', def('label'))).toBe('label');
    expect(cellKind(object, 'due', def('date'))).toBe('date');
  });
  it('writes nothing but the date of a to-do', () => {
    expect(cellKind(todo, 'due', undefined)).toBe('date');
    expect(cellKind(todo, 'title', undefined)).toBeNull();
    expect(cellKind(todo, 'p', def('text'))).toBeNull();
  });
  it('leaves what is computed, or not of the row type, alone', () => {
    for (const col of ['type', 'created', 'updated', 'tags']) expect(cellKind(object, col, undefined)).toBeNull();
    expect(cellKind({ ...object, title: '2026-03-05' } as Row, 'title', undefined)).toBeNull();
  });
});
