import { describe, it, expect } from 'vitest';
import type { AnnotoObject, ObjectType } from '../../types/domain';
import { monthGrid, objectsByDay, viewDays, shiftAnchor, periodTitle, datePropsOn } from './calendar';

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

describe('viewDays', () => {
  it('a week is the 7 days, Sunday-first, holding the anchor', () => {
    expect(viewDays('week', '2026-12-04')).toEqual([
      '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05',
    ]);
  });

  it('a week crosses the year when it has to', () => {
    const w = viewDays('week', '2026-12-31');
    expect(w[0]).toBe('2026-12-27');
    expect(w[6]).toBe('2027-01-02');
  });

  it('3 days start at the anchor', () => {
    expect(viewDays('3day', '2026-12-04')).toEqual(['2026-12-04', '2026-12-05', '2026-12-06']);
  });

  it('a day is the anchor', () => {
    expect(viewDays('day', '2026-12-04')).toEqual(['2026-12-04']);
  });
});

describe('shiftAnchor', () => {
  it('a month step lands on the 1st of the next or previous month', () => {
    expect(shiftAnchor('month', '2026-12-04', 1)).toBe('2027-01-01');
    expect(shiftAnchor('month', '2026-12-04', -1)).toBe('2026-11-01');
    expect(shiftAnchor('month', '2026-01-31', -1)).toBe('2025-12-01');
  });

  it('a week step is 7 days, a 3-day step is 3', () => {
    expect(shiftAnchor('week', '2026-12-04', 1)).toBe('2026-12-11');
    expect(shiftAnchor('week', '2026-12-04', -1)).toBe('2026-11-27');
    expect(shiftAnchor('3day', '2026-12-30', 1)).toBe('2027-01-02');
    expect(shiftAnchor('day', '2026-12-31', 1)).toBe('2027-01-01');
  });
});

describe('periodTitle', () => {
  const plain = (s: string) => s.replace(/\s/g, ' ');
  it('names the month, or the range of days', () => {
    expect(periodTitle('month', '2026-12-04')).toBe('December 2026');
    expect(plain(periodTitle('week', '2026-12-04'))).toBe('Nov 29 – Dec 5, 2026');
    expect(plain(periodTitle('week', '2026-12-31'))).toBe('Dec 27, 2026 – Jan 2, 2027');
    expect(plain(periodTitle('3day', '2026-12-04'))).toBe('Dec 4 – 6, 2026');
    expect(periodTitle('day', '2026-12-04')).toBe('Friday, Dec 4, 2026');
  });
});

describe('datePropsOn', () => {
  it('names every date property that puts the object on that day', () => {
    const b = obj('b1', 'bk', 'Dune', { due: '2026-06-10', started: '2026-06-10' });
    expect(datePropsOn(b, bookType, '2026-06-10')).toEqual(['due', 'started']);
  });

  it('skips date properties on other days and non-date properties', () => {
    const type: ObjectType = { ...bookType, properties: [...bookType.properties, { id: 'note', name: 'Note', kind: 'text' }] };
    const b = obj('b1', 'bk', 'Dune', { due: '2026-06-10', started: '2026-06-01', note: '2026-06-10' });
    expect(datePropsOn(b, type, '2026-06-10')).toEqual(['due']);
    expect(datePropsOn(b, type, '2026-06-11')).toEqual([]);
  });

  it('is empty for an object without properties', () => {
    expect(datePropsOn(obj('p1', 'bk', 'P', null), bookType, '2026-06-10')).toEqual([]);
  });
});
