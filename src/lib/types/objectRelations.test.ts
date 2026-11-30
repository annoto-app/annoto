import { describe, it, expect } from 'vitest';
import type { PropertyDef } from '../../types/domain';
import { extractRelations } from './objectRelations';

const peopleDef: PropertyDef = { id: 'p1', name: 'People', kind: 'object' };
const orgsDef: PropertyDef = { id: 'p2', name: 'Orgs', kind: 'object' };
const textDef: PropertyDef = { id: 'p3', name: 'Note', kind: 'text' };

describe('extractRelations', () => {
  it('emits one edge per object-def target id, ignoring scalar defs', () => {
    const edges = extractRelations([peopleDef, textDef], { p1: ['a', 'b'], p3: 'hi' });
    expect(edges).toEqual([
      { sourcePropertyId: 'p1', targetId: 'a' },
      { sourcePropertyId: 'p1', targetId: 'b' },
    ]);
  });

  it('spans multiple object defs', () => {
    const edges = extractRelations([peopleDef, orgsDef], { p1: ['a'], p2: ['c'] });
    expect(edges).toEqual([
      { sourcePropertyId: 'p1', targetId: 'a' },
      { sourcePropertyId: 'p2', targetId: 'c' },
    ]);
  });

  it('dedups repeated ids and tolerates non-arrays / missing / null map', () => {
    expect(extractRelations([peopleDef], { p1: ['a', 'a'] })).toEqual([
      { sourcePropertyId: 'p1', targetId: 'a' },
    ]);
    expect(extractRelations([peopleDef], { p1: 'nope' })).toEqual([]);
    expect(extractRelations([peopleDef], {})).toEqual([]);
    expect(extractRelations([peopleDef], null)).toEqual([]);
  });
});
