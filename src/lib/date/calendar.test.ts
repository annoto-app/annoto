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
  it('draws the weeks the month touches, from the day weeks start on', () => {
    // December 2026 runs Tuesday the 1st to Thursday the 31st.
    const monday = monthGrid(2026, 12, 1);
    expect(monday).toHaveLength(5);
    expect(monday.every((w) => w.length === 7)).toBe(true);
    expect([monday[0][0], monday[4][6]]).toEqual(['2026-11-30', '2027-01-03']);
    const sunday = monthGrid(2026, 12, 0);
    expect(sunday).toHaveLength(5);
    expect([sunday[0][0], sunday[4][6]]).toEqual(['2026-11-29', '2027-01-02']);
  });

  it('takes 4 to 6 weeks, never one with no day of the month', () => {
    expect(monthGrid(2027, 2, 1)).toHaveLength(4); // February 2027: Monday the 1st to Sunday the 28th
    expect(monthGrid(2027, 2, 0)).toHaveLength(5);
    expect(monthGrid(2026, 8, 1)).toHaveLength(6); // August 2026 starts on a Saturday
    for (const first of [0, 1] as const) {
      for (let month = 1; month <= 12; month++) {
        const weeks = monthGrid(2026, month, first);
        expect(weeks.every((w) => w.some((iso) => Number(iso.slice(5, 7)) === month))).toBe(true);
        expect(weeks.flat().filter((iso) => Number(iso.slice(5, 7)) === month)).toHaveLength(new Date(Date.UTC(2026, month, 0)).getUTCDate());
      }
    }
  });

  it('handles a leap February', () => {
    expect(monthGrid(2024, 2, 1).flat()).toContain('2024-02-29');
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
  it('a week is the 7 days holding the anchor, from the day weeks start on', () => {
    expect(viewDays('week', '2026-12-04', 1)).toEqual([
      '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06',
    ]);
    expect(viewDays('week', '2026-12-04', 0)[0]).toBe('2026-11-29');
    // A Sunday ends one week, or starts the next.
    expect(viewDays('week', '2026-12-06', 1)[0]).toBe('2026-11-30');
    expect(viewDays('week', '2026-12-06', 0)[0]).toBe('2026-12-06');
  });

  it('a week crosses the year when it has to', () => {
    const w = viewDays('week', '2026-12-31', 0);
    expect(w[0]).toBe('2026-12-27');
    expect(w[6]).toBe('2027-01-02');
  });

  it('3 days start at the anchor', () => {
    expect(viewDays('3day', '2026-12-04', 1)).toEqual(['2026-12-04', '2026-12-05', '2026-12-06']);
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
  });
});

describe('periodTitle', () => {
  const plain = (s: string) => s.replace(/\s/g, ' ');
  it('names the month, or the range of days', () => {
    expect(periodTitle('month', '2026-12-04', 0)).toBe('December 2026');
    expect(plain(periodTitle('week', '2026-12-04', 0))).toBe('Nov 29 – Dec 5, 2026');
    expect(plain(periodTitle('week', '2026-12-31', 0))).toBe('Dec 27, 2026 – Jan 2, 2027');
    expect(plain(periodTitle('3day', '2026-12-04', 0))).toBe('Dec 4 – 6, 2026');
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
