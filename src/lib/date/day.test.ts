import { describe, it, expect } from 'vitest';
import { addDays, formatDayLong, todayIso, msUntilNextMidnight, isoWeek } from './day';

describe('day', () => {
  it('addDays steps forward and back, crossing month/year boundaries', () => {
    expect(addDays('2026-06-06', 1)).toBe('2026-06-07');
    expect(addDays('2026-06-06', -1)).toBe('2026-06-05');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29'); // leap year
  });

  it('formatDayLong renders a human label', () => {
    const label = formatDayLong('2026-06-06');
    expect(label).toContain('June');
    expect(label).toContain('2026');
    expect(label).toContain('6');
  });

  it('todayIso returns an ISO yyyy-mm-dd string', () => {
    expect(todayIso()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('msUntilNextMidnight counts down to the next local midnight', () => {
    // 23:00:00.000 local → exactly 1 hour to the next midnight.
    const oneHourBefore = new Date(2026, 6, 1, 23, 0, 0, 0);
    expect(msUntilNextMidnight(oneHourBefore)).toBe(60 * 60 * 1000);

    // 00:00:00.000 local → a full day to the FOLLOWING midnight (always positive).
    const atMidnight = new Date(2026, 6, 1, 0, 0, 0, 0);
    expect(msUntilNextMidnight(atMidnight)).toBe(24 * 60 * 60 * 1000);

    // One ms before midnight → 1ms remaining, and it is strictly positive.
    const justBefore = new Date(2026, 6, 1, 23, 59, 59, 999);
    expect(msUntilNextMidnight(justBefore)).toBe(1);
    expect(msUntilNextMidnight(justBefore)).toBeGreaterThan(0);
  });
});

describe('isoWeek', () => {
  it('numbers weeks the ISO way, including year-boundary edge cases', () => {
    expect(isoWeek('2026-09-22')).toBe(39);
    expect(isoWeek('2021-01-03')).toBe(53); // Sunday belongs to 2020's last week
    expect(isoWeek('2024-12-30')).toBe(1);  // Monday already in 2025's week 1
  });
});

describe('dateLabel', () => {
  it('drops the year inside the current year and keeps it otherwise', async () => {
    const { dateLabel } = await import('./day');
    expect(dateLabel('2026-12-02', '2026-11-27')).toBe('Wed, Dec 2');
    expect(dateLabel('2027-01-05', '2026-11-27')).toBe('Jan 5, 2027');
    expect(dateLabel('not-a-date', '2026-11-27')).toBe('not-a-date');
  });
});
