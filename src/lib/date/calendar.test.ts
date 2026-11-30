import { describe, it, expect } from 'vitest';
import type { AnnotoObject, ObjectType } from '../../types/domain';
import { monthGrid, objectsByDay } from './calendar';

const bookType: ObjectType = {
  id: 'bk', name: 'Book', icon: null, color: null, isBuiltin: false,
  properties: [
    { id: 'due', name: 'Due', kind: 'date' },
    { id: 'started', name: 'Started', kind: 'date' },
  ],
  createdAt: '', updatedAt: '',
};
const obj = (
  id: string, typeId: string, title: string, properties: Record<string, unknown> | null,
): AnnotoObject => ({ id, typeId, title, properties, inbox: false, createdAt: '', updatedAt: '' });

describe('monthGrid', () => {
  it('returns 6 weeks of 7 days, Sunday-first, covering the month', () => {
    const g = monthGrid(2026, 6); // June 2026; the 1st is a Monday
    expect(g).toHaveLength(6);
    expect(g.every((w) => w.length === 7)).toBe(true);
    expect(g[0][0]).toBe('2026-05-31'); // Sunday before June 1
    expect(g[0][1]).toBe('2026-06-01');
    const flat = g.flat();
    expect(flat).toContain('2026-06-01');
    expect(flat).toContain('2026-06-30');
  });

  it('handles a leap February', () => {
    expect(monthGrid(2024, 2).flat()).toContain('2024-02-29');
  });
});

describe('objectsByDay', () => {
  it('places a daily note on its title day', () => {
    const daily = obj('d1', 'daily', '2026-06-06', null);
    const m = objectsByDay([daily], [], 'daily');
    expect(m.get('2026-06-06')?.map((o) => o.id)).toEqual(['d1']);
  });

  it('places a dated object on each date-property day, deduped', () => {
    const b1 = obj('b1', 'bk', 'Dune', { due: '2026-06-10', started: '2026-06-10' }); // same day twice
    const b2 = obj('b2', 'bk', 'Foundation', { due: '2026-06-12', started: '2026-06-01' });
    const m = objectsByDay([b1, b2], [bookType], null);
    expect(m.get('2026-06-10')?.map((o) => o.id)).toEqual(['b1']); // deduped to one
    expect(m.get('2026-06-12')?.map((o) => o.id)).toEqual(['b2']);
    expect(m.get('2026-06-01')?.map((o) => o.id)).toEqual(['b2']);
  });

  it('ignores no-date objects, unknown types, null props, and non-ISO values', () => {
    const none = obj('n1', 'bk', 'Empty', {});
    const unknown = obj('u1', 'zzz', 'X', { due: '2026-06-05' });
    const nullp = obj('p1', 'bk', 'P', null);
    const bad = obj('x1', 'bk', 'Bad', { due: 'not-a-date' });
    const m = objectsByDay([none, unknown, nullp, bad], [bookType], null);
    expect(m.size).toBe(0);
  });
});
