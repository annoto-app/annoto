import { describe, it, expect } from 'vitest';
import type { ObjectType } from '../../types/domain';
import { unionDefs } from './unionDefs';

function makeType(id: string, props: ObjectType['properties']): ObjectType {
  return {
    id,
    name: id,
    icon: null,
    color: null,
    isBuiltin: false,
    properties: props,
    createdAt: '2024-01-01',
    updatedAt: '2024-01-01',
  };
}

describe('unionDefs', () => {
  it('dedupes defs with the same (name, kind) — first type wins', () => {
    const typeA = makeType('a', [
      { id: 'a-status', name: 'Status', kind: 'label', choices: ['Todo', 'Done'] },
    ]);
    const typeB = makeType('b', [
      { id: 'b-status', name: 'Status', kind: 'label', choices: ['Open', 'Closed'] },
    ]);

    const result = unionDefs(['a', 'b'], [typeA, typeB]);

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('a-status');
  });

  it('keeps defs with the same name but different kind as separate entries', () => {
    const typeA = makeType('a', [{ id: 'a-notes', name: 'Notes', kind: 'text' }]);
    const typeB = makeType('b', [{ id: 'b-notes', name: 'Notes', kind: 'number' }]);

    const result = unionDefs(['a', 'b'], [typeA, typeB]);

    expect(result).toHaveLength(2);
    expect(result.map((d) => d.kind)).toEqual(['text', 'number']);
  });

  it('tolerates unknown type ids gracefully', () => {
    const typeA = makeType('a', [{ id: 'a-p', name: 'Priority', kind: 'label', choices: ['High'] }]);

    const result = unionDefs(['a', 'unknown-id'], [typeA]);

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('a-p');
  });

  it('single type returns its defs verbatim', () => {
    const typeA = makeType('a', [
      { id: 'a-1', name: 'Due', kind: 'date' },
      { id: 'a-2', name: 'Done', kind: 'checkbox' },
    ]);

    const result = unionDefs(['a'], [typeA]);

    expect(result).toHaveLength(2);
    expect(result[0].id).toBe('a-1');
    expect(result[1].id).toBe('a-2');
  });

  it('empty typeIds returns empty array', () => {
    const typeA = makeType('a', [{ id: 'a-1', name: 'Title', kind: 'text' }]);

    const result = unionDefs([], [typeA]);

    expect(result).toHaveLength(0);
  });

  it('merges three types — unique defs across all three appear in order', () => {
    const typeA = makeType('a', [
      { id: 'a-status', name: 'Status', kind: 'label', choices: ['A'] },
      { id: 'a-owner', name: 'Owner', kind: 'object' },
    ]);
    const typeB = makeType('b', [
      { id: 'b-status', name: 'Status', kind: 'label', choices: ['B'] }, // deduped
      { id: 'b-due', name: 'Due', kind: 'date' },
    ]);
    const typeC = makeType('c', [
      { id: 'c-notes', name: 'Notes', kind: 'text' },
    ]);

    const result = unionDefs(['a', 'b', 'c'], [typeA, typeB, typeC]);

    // Status deduped → 3 unique: Status(label), Owner(object), Due(date), Notes(text)
    expect(result).toHaveLength(4);
    expect(result.map((d) => d.id)).toEqual(['a-status', 'a-owner', 'b-due', 'c-notes']);
  });
});
