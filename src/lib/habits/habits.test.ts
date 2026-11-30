import { describe, it, expect } from 'vitest';
import type { TemplateSet } from '../../types/domain';
import { checkinKey, habitsForDay, habitStreak, habitWeek } from './habits';

const doc = { type: 'doc', content: [] };
// 2026-09-21 is a Monday. Workday (default) tracks both; Mondays track only journaling.
const SET: TemplateSet = {
  defaultId: 'workday',
  habits: [{ id: 'j', name: 'Journaling' }, { id: 'r', name: 'Read 20 min' }],
  templates: [
    { id: 'workday', name: 'Workday', weekday: null, doc, habitIds: ['j', 'r'] },
    { id: 'monday', name: 'Monday', weekday: 1, doc, habitIds: ['j'] },
  ],
};
const done = (...keys: [string, string][]) => new Set(keys.map(([d, h]) => checkinKey(d, h)));

describe('habitsForDay', () => {
  it('returns the habits of the template that applies to the day', () => {
    expect(habitsForDay(SET, '2026-09-22').map((h) => h.id)).toEqual(['j', 'r']);
    expect(habitsForDay(SET, '2026-09-21').map((h) => h.id)).toEqual(['j']);
  });

  it('skips habits on days before they were added', () => {
    const set = { ...SET, habits: [{ id: 'j', name: 'Journaling', since: '2026-09-23' }] };
    expect(habitsForDay(set, '2026-09-22')).toEqual([]);
    expect(habitsForDay(set, '2026-09-23').map((h) => h.id)).toEqual(['j']);
  });

  it('is empty without a set, habits, or ids that no longer exist', () => {
    expect(habitsForDay(null, '2026-09-22')).toEqual([]);
    expect(habitsForDay({ ...SET, habits: [] }, '2026-09-22')).toEqual([]);
  });
});

describe('habitStreak', () => {
  it('counts consecutive scheduled days that are done', () => {
    const c = done(['2026-09-22', 'r'], ['2026-09-23', 'r'], ['2026-09-20', 'r']);
    // Mon 21 doesn't schedule "r", so it neither counts nor breaks the streak.
    expect(habitStreak(SET, c, 'r', '2026-09-23', '2026-09-23')).toBe(3);
  });

  it('does not break on today while it is still open', () => {
    const c = done(['2026-09-22', 'j']);
    expect(habitStreak(SET, c, 'j', '2026-09-23', '2026-09-23')).toBe(1);
  });

  it('breaks on a missed scheduled day', () => {
    const c = done(['2026-09-23', 'j'], ['2026-09-21', 'j']);
    expect(habitStreak(SET, c, 'j', '2026-09-23', '2026-09-23')).toBe(1);
  });
});

describe('habitWeek', () => {
  it('marks the seven days ending on the viewed day', () => {
    const c = done(['2026-09-22', 'r']);
    expect(habitWeek(SET, c, 'r', '2026-09-23', '2026-09-23')).toEqual(
      // Thu17 Fri18 Sat19 Sun20 Mon21(off) Tue22 Wed23(today, open)
      ['missed', 'missed', 'missed', 'missed', 'off', 'done', 'pending'],
    );
  });

  it('treats days before the habit existed as off', () => {
    const set = { ...SET, habits: [{ id: 'r', name: 'Read 20 min', since: '2026-09-22' }] };
    expect(habitWeek(set, new Set(), 'r', '2026-09-23', '2026-09-23')).toEqual(
      ['off', 'off', 'off', 'off', 'off', 'missed', 'pending'],
    );
  });

  it('never marks a future day as missed', () => {
    expect(habitWeek(SET, new Set(), 'r', '2026-09-24', '2026-09-23').at(-1)).toBe('pending');
  });
});
