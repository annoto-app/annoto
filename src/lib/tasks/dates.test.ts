import { describe, it, expect } from 'vitest';
import { parseNaturalDate, effectiveTaskDate } from './dates';

const T = '2026-06-11'; // Thursday

describe('parseNaturalDate', () => {
  it('reads how far away a day is', () => {
    const read = (q: string) => parseNaturalDate(q, T);
    expect(read('yesterday')).toEqual({ date: '2026-06-10', label: 'Yesterday' });
    expect(read('in 3 days')).toEqual({ date: '2026-06-14', label: 'In 3 days' });
    expect(read('in 2 weeks')?.date).toBe('2026-06-25');
    expect(read('in a week')?.date).toBe('2026-06-18');
    expect(read('in 1 month')?.date).toBe('2026-07-11');
    expect(read('next month')).toEqual({ date: '2026-07-11', label: 'Next month' });
    expect(parseNaturalDate('next month', '2026-01-31')?.date).toBe('2026-02-28');
    expect(read('in a hurry')).toBeNull();
  });

  it('next friday is the one of the week after this', () => {
    expect(parseNaturalDate('next friday', T)).toEqual({ date: '2026-06-19', label: 'Next Friday' });
    expect(parseNaturalDate('next monday', T)?.date).toBe('2026-06-15');
    expect(parseNaturalDate('next sunday', '2026-06-14')?.date).toBe('2026-06-21');
    expect(parseNaturalDate('next thing', T)).toBeNull();
  });

  it('takes a month\'s whole name, and a year', () => {
    expect(parseNaturalDate('June 18', T)?.date).toBe('2026-06-18');
    expect(parseNaturalDate('18 september', T)?.date).toBe('2026-09-18');
    expect(parseNaturalDate('sept 18', T)?.date).toBe('2026-09-18');
    expect(parseNaturalDate('jan 5, 2030', T)).toEqual({ date: '2030-01-05', label: 'Jan 5, 2030' });
    expect(parseNaturalDate('5 jan 2020', T)?.date).toBe('2020-01-05');
    expect(parseNaturalDate('junk 18', T)).toBeNull();
    expect(parseNaturalDate('feb 30 2027', T)).toBeNull();
  });

  // ── relative keywords ──────────────────────────────────────────────────────
  it('today → today ISO + label Today', () => {
    expect(parseNaturalDate('today', T)).toEqual({ date: '2026-06-11', label: 'Today' });
  });

  it('TODAY (uppercase) → same result', () => {
    expect(parseNaturalDate('TODAY', T)).toEqual({ date: '2026-06-11', label: 'Today' });
  });

  it('  today  (whitespace) → same result', () => {
    expect(parseNaturalDate('  today  ', T)).toEqual({ date: '2026-06-11', label: 'Today' });
  });

  it('tomorrow → next day ISO + label Tomorrow', () => {
    expect(parseNaturalDate('tomorrow', T)?.date).toBe('2026-06-12');
    expect(parseNaturalDate('tomorrow', T)?.label).toBe('Tomorrow');
  });

  it('next week → +7 days', () => {
    expect(parseNaturalDate('next week', T)?.date).toBe('2026-06-18');
  });

  it('next week label is Next week', () => {
    expect(parseNaturalDate('next week', T)?.label).toBe('Next week');
  });

  // ── weekday names ──────────────────────────────────────────────────────────
  it('monday (today Thu) → 2026-06-15', () => {
    expect(parseNaturalDate('monday', T)?.date).toBe('2026-06-15');
  });

  it('Monday (capitalized) → 2026-06-15', () => {
    expect(parseNaturalDate('Monday', T)?.date).toBe('2026-06-15');
  });

  it('monday label is Monday', () => {
    expect(parseNaturalDate('monday', T)?.label).toBe('Monday');
  });

  it('thursday when today is Thursday → next week (+7)', () => {
    expect(parseNaturalDate('thursday', T)?.date).toBe('2026-06-18');
  });

  it('wednesday (today Thu) → next Wednesday 2026-06-17', () => {
    expect(parseNaturalDate('wednesday', T)?.date).toBe('2026-06-17');
  });

  it('friday (today Thu) → tomorrow Friday 2026-06-12', () => {
    expect(parseNaturalDate('friday', T)?.date).toBe('2026-06-12');
  });

  it('sunday (today Thu) → 2026-06-14', () => {
    expect(parseNaturalDate('sunday', T)?.date).toBe('2026-06-14');
  });

  it('all weekday labels are capitalized', () => {
    expect(parseNaturalDate('tuesday', T)?.label).toBe('Tuesday');
    expect(parseNaturalDate('saturday', T)?.label).toBe('Saturday');
  });

  // ── Mon DD / DD Mon formats ────────────────────────────────────────────────
  it('Jun 18 → 2026-06-18, label Jun 18', () => {
    expect(parseNaturalDate('Jun 18', T)).toEqual({ date: '2026-06-18', label: 'Jun 18' });
  });

  it('18 Jun → 2026-06-18, label Jun 18', () => {
    expect(parseNaturalDate('18 Jun', T)).toEqual({ date: '2026-06-18', label: 'Jun 18' });
  });

  it('Jan 5 (past month in current year) → 2027-01-05', () => {
    expect(parseNaturalDate('Jan 5', T)?.date).toBe('2027-01-05');
  });

  it('Jan 05 (leading zero) → 2027-01-05', () => {
    expect(parseNaturalDate('Jan 05', T)?.date).toBe('2027-01-05');
  });

  it('5 Jan → 2027-01-05', () => {
    expect(parseNaturalDate('5 Jan', T)?.date).toBe('2027-01-05');
  });

  it('Jun 11 (same as today) → still 2026-06-11', () => {
    // Same-day month-day input: date is NOT in the past → current year is correct
    expect(parseNaturalDate('Jun 11', T)?.date).toBe('2026-06-11');
  });

  it('Jun 10 (yesterday) → next year 2027-06-10', () => {
    expect(parseNaturalDate('Jun 10', T)?.date).toBe('2027-06-10');
  });

  it('case-insensitive month abbreviation: jun 18', () => {
    expect(parseNaturalDate('jun 18', T)?.date).toBe('2026-06-18');
  });

  it('JUN 18 uppercase', () => {
    expect(parseNaturalDate('JUN 18', T)?.date).toBe('2026-06-18');
  });

  it('Jun 32 (invalid day) → null', () => {
    expect(parseNaturalDate('Jun 32', T)).toBeNull();
  });

  it('Feb 30 (invalid day) → null', () => {
    expect(parseNaturalDate('Feb 30', T)).toBeNull();
  });

  // ── ISO passthrough ────────────────────────────────────────────────────────
  it('ISO yyyy-mm-dd passthrough → same date + ISO as label', () => {
    expect(parseNaturalDate('2026-07-01', T)).toEqual({ date: '2026-07-01', label: '2026-07-01' });
  });

  it('invalid ISO (bad month) → null', () => {
    expect(parseNaturalDate('2026-13-01', T)).toBeNull();
  });

  it('invalid ISO (bad day) → null', () => {
    expect(parseNaturalDate('2026-06-00', T)).toBeNull();
  });

  // ── garbage / empty ────────────────────────────────────────────────────────
  it('garbage string → null', () => {
    expect(parseNaturalDate('garbage', T)).toBeNull();
  });

  it('empty string → null', () => {
    expect(parseNaturalDate('', T)).toBeNull();
  });

  it('only whitespace → null', () => {
    expect(parseNaturalDate('   ', T)).toBeNull();
  });

  it('numeric-only → null', () => {
    expect(parseNaturalDate('42', T)).toBeNull();
  });
});

describe('effectiveTaskDate', () => {
  const dailyTypeId = 'daily-type-id';

  it('explicit ISO wins over daily source', () => {
    const source = { typeId: dailyTypeId, title: '2026-06-11' };
    expect(effectiveTaskDate('2026-07-01', source, dailyTypeId)).toBe('2026-07-01');
  });

  it('no explicit + daily source with ISO title → source title', () => {
    const source = { typeId: dailyTypeId, title: '2026-06-11' };
    expect(effectiveTaskDate(null, source, dailyTypeId)).toBe('2026-06-11');
  });

  it('no explicit + non-daily source → null', () => {
    const source = { typeId: 'page-type-id', title: '2026-06-11' };
    expect(effectiveTaskDate(null, source, dailyTypeId)).toBeNull();
  });

  it('no explicit + daily source with non-ISO title → null', () => {
    const source = { typeId: dailyTypeId, title: 'My Page' };
    expect(effectiveTaskDate(null, source, dailyTypeId)).toBeNull();
  });

  it('no explicit + daily source + dailyTypeId null → null', () => {
    const source = { typeId: dailyTypeId, title: '2026-06-11' };
    expect(effectiveTaskDate(null, source, null)).toBeNull();
  });

  it('explicit null and non-daily source with ISO title → null', () => {
    const source = { typeId: 'other-type', title: '2026-09-01' };
    expect(effectiveTaskDate(null, source, dailyTypeId)).toBeNull();
  });
});
