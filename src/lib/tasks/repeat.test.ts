import { describe, it, expect } from 'vitest';
import {
  describeRule,
  firstOccurrence,
  formatRule,
  nextOccurrence,
  parseRepeatText,
  parseRule,
  type RepeatRule,
} from './repeat';

// 2026-12-05 is a Saturday.
const TODAY = '2026-12-05';

const weekly = (days: number[], interval = 1): RepeatRule => ({ freq: 'weekly', interval, days });

describe('formatRule / parseRule', () => {
  it('round-trips every kind through the stored text', () => {
    const rules: RepeatRule[] = [
      { freq: 'daily', interval: 1 },
      { freq: 'daily', interval: 3 },
      weekly([1]),
      weekly([1, 4], 2),
      { freq: 'monthly', interval: 1, day: 15 },
      { freq: 'monthly', interval: 6, day: 31 },
    ];
    for (const r of rules) expect(parseRule(formatRule(r))).toEqual(r);
  });

  it('writes an RRULE subset, interval left out when 1', () => {
    expect(formatRule({ freq: 'daily', interval: 1 })).toBe('FREQ=DAILY');
    expect(formatRule(weekly([4, 1], 2))).toBe('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH');
    expect(formatRule({ freq: 'monthly', interval: 1, day: 15 })).toBe('FREQ=MONTHLY;BYMONTHDAY=15');
  });

  it('refuses what this version does not understand, so it never repeats on a guess', () => {
    for (const raw of [
      null, 42, '', 'Monday', 'Today', 'FREQ=YEARLY', 'FREQ=DAILY;COUNT=3', 'FREQ=DAILY;INTERVAL=0',
      'FREQ=DAILY;INTERVAL=100', 'FREQ=WEEKLY', 'FREQ=WEEKLY;BYDAY=XX', 'FREQ=MONTHLY;BYMONTHDAY=32',
      'FREQ=DAILY;BYDAY=MO', 'FREQ=DAILY;FREQ=DAILY', 'FREQ=DAILY;INTERVAL=2.5', 'x'.repeat(200),
    ]) {
      expect(parseRule(raw), String(raw)).toBeNull();
    }
  });
});

describe('describeRule', () => {
  it('reads like a person would say it', () => {
    expect(describeRule({ freq: 'daily', interval: 1 })).toBe('Every day');
    expect(describeRule({ freq: 'daily', interval: 3 })).toBe('Every 3 days');
    expect(describeRule(weekly([1]))).toBe('Every Monday');
    expect(describeRule(weekly([4, 1]))).toBe('Every Monday and Thursday');
    expect(describeRule(weekly([1, 3, 5]))).toBe('Every Monday, Wednesday and Friday');
    expect(describeRule(weekly([1, 2, 3, 4, 5]))).toBe('Every weekday');
    expect(describeRule(weekly([0, 6]))).toBe('Every Saturday and Sunday');
    expect(describeRule(weekly([1], 2))).toBe('Every 2 weeks on Monday');
    expect(describeRule({ freq: 'monthly', interval: 1, day: 1 })).toBe('Every month on the 1st');
    expect(describeRule({ freq: 'monthly', interval: 1, day: 22 })).toBe('Every month on the 22nd');
    expect(describeRule({ freq: 'monthly', interval: 3, day: 13 })).toBe('Every 3 months on the 13th');
  });
});

describe('parseRepeatText', () => {
  const cases: Array<[string, RepeatRule]> = [
    ['every day', { freq: 'daily', interval: 1 }],
    ['Daily', { freq: 'daily', interval: 1 }],
    ['every 3 days', { freq: 'daily', interval: 3 }],
    ['every other day', { freq: 'daily', interval: 2 }],
    ['every week', weekly([6])],
    ['weekly', weekly([6])],
    ['every 2 weeks', weekly([6], 2)],
    ['every other week on tuesday', weekly([2], 2)],
    ['every monday', weekly([1])],
    ['every Mon', weekly([1])],
    ['every mondays', weekly([1])],
    ['every mon, thu', weekly([1, 4])],
    ['every tues and thurs', weekly([2, 4])],
    ['every mon wed & fri', weekly([1, 3, 5])],
    ['every weekday', weekly([1, 2, 3, 4, 5])],
    ['weekdays', weekly([1, 2, 3, 4, 5])],
    ['every month', { freq: 'monthly', interval: 1, day: 5 }],
    ['monthly', { freq: 'monthly', interval: 1, day: 5 }],
    ['every 2 months', { freq: 'monthly', interval: 2, day: 5 }],
    ['every month on the 15th', { freq: 'monthly', interval: 1, day: 15 }],
    ['monthly on 1', { freq: 'monthly', interval: 1, day: 1 }],
    ['every 3 months on the 31st', { freq: 'monthly', interval: 3, day: 31 }],
    ['every 15th', { freq: 'monthly', interval: 1, day: 15 }],
    ['  every   day  ', { freq: 'daily', interval: 1 }],
  ];
  for (const [text, rule] of cases) {
    it(`reads "${text}"`, () => expect(parseRepeatText(text, TODAY)).toEqual(rule));
  }

  it('returns null for what is not a repeat', () => {
    for (const text of [
      '', 'every', 'every ', 'every m', 'monday', 'tomorrow', 'every 0 days', 'every 100 days', 'every 32nd',
      'every month on the 32nd', 'every funday', 'every 2 mondays', 'every other weekday', 'every day on monday',
    ]) {
      expect(parseRepeatText(text, TODAY), text).toBeNull();
    }
  });
});

describe('firstOccurrence', () => {
  it('starts today when today fits, else the next fitting day', () => {
    expect(firstOccurrence({ freq: 'daily', interval: 4 }, TODAY)).toBe(TODAY);
    expect(firstOccurrence(weekly([6]), TODAY)).toBe(TODAY);
    expect(firstOccurrence(weekly([1]), TODAY)).toBe('2026-12-07');
    expect(firstOccurrence(weekly([3, 5]), TODAY)).toBe('2026-12-09');
    expect(firstOccurrence({ freq: 'monthly', interval: 1, day: 5 }, TODAY)).toBe(TODAY);
    expect(firstOccurrence({ freq: 'monthly', interval: 1, day: 4 }, TODAY)).toBe('2027-01-04');
    expect(firstOccurrence({ freq: 'monthly', interval: 1, day: 31 }, '2027-02-10')).toBe('2027-02-28');
  });
});

describe('nextOccurrence', () => {
  it('steps from the due day when done on time or early', () => {
    expect(nextOccurrence({ freq: 'daily', interval: 1 }, TODAY, TODAY)).toBe('2026-12-06');
    expect(nextOccurrence({ freq: 'daily', interval: 3 }, '2026-12-10', TODAY)).toBe('2026-12-13');
    expect(nextOccurrence(weekly([1]), '2026-12-07', TODAY)).toBe('2026-12-14');
    expect(nextOccurrence(weekly([1, 4]), '2026-12-07', TODAY)).toBe('2026-12-10');
    expect(nextOccurrence({ freq: 'monthly', interval: 1, day: 15 }, '2026-12-15', TODAY)).toBe('2027-01-15');
  });

  it('skips past days when done late, keeping the series cadence', () => {
    // Due Dec 1, done Dec 5: every day → Dec 6, not the already-past Dec 2.
    expect(nextOccurrence({ freq: 'daily', interval: 1 }, '2026-12-01', TODAY)).toBe('2026-12-06');
    // Every 3 days from Nov 20: Nov 23, 26, 29, Dec 2, 5 (today, already past when done), 8.
    expect(nextOccurrence({ freq: 'daily', interval: 3 }, '2026-11-20', TODAY)).toBe('2026-12-08');
    // Every Monday due Nov 16, done Saturday Dec 5 → Monday Dec 7.
    expect(nextOccurrence(weekly([1]), '2026-11-16', TODAY)).toBe('2026-12-07');
    // Every 2 weeks on Monday from Nov 16: Nov 30 is past, Dec 14 is next (not Dec 7, an off week).
    expect(nextOccurrence(weekly([1], 2), '2026-11-16', TODAY)).toBe('2026-12-14');
    expect(nextOccurrence({ freq: 'monthly', interval: 2, day: 10 }, '2026-08-10', TODAY)).toBe('2026-12-10');
  });

  it('keeps the month day across short months', () => {
    const r: RepeatRule = { freq: 'monthly', interval: 1, day: 31 };
    expect(nextOccurrence(r, '2027-01-31', '2027-01-31')).toBe('2027-02-28');
    expect(nextOccurrence(r, '2027-02-28', '2027-02-28')).toBe('2027-03-31');
    expect(nextOccurrence(r, '2028-01-31', '2028-01-31')).toBe('2028-02-29');
  });

  it('crosses a year end', () => {
    expect(nextOccurrence(weekly([5]), '2026-12-25', '2026-12-25')).toBe('2027-01-01');
    expect(nextOccurrence({ freq: 'monthly', interval: 1, day: 20 }, '2026-12-20', '2026-12-20')).toBe('2027-01-20');
  });

  it('is always after both the due day and today', () => {
    const rules: RepeatRule[] = [
      { freq: 'daily', interval: 7 }, weekly([0, 3], 3), { freq: 'monthly', interval: 5, day: 29 },
    ];
    for (const r of rules) {
      for (const due of ['2025-01-31', '2026-12-05', '2027-06-30']) {
        const next = nextOccurrence(r, due, TODAY);
        expect(next > due && next > TODAY, `${formatRule(r)} ${due} → ${next}`).toBe(true);
      }
    }
  });
});
