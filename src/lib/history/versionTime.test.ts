import { describe, expect, it } from 'vitest';
import { dayLabel, timeLabel, whenLabel } from './versionTime';

describe('versionTime', () => {
  const now = new Date(2026, 11, 5, 15, 0);
  it('names today and yesterday, and dates the rest', () => {
    expect(dayLabel(new Date(2026, 11, 5, 9, 0).toISOString(), now)).toBe('Today');
    expect(dayLabel(new Date(2026, 11, 4, 23, 0).toISOString(), now)).toBe('Yesterday');
    expect(dayLabel(new Date(2026, 11, 2, 9, 0).toISOString(), now)).toBe('Wed, Dec 2');
    expect(dayLabel(new Date(2025, 11, 2, 9, 0).toISOString(), now)).toBe('Dec 2, 2025');
  });

  it('says the time alone for today, and the day before it otherwise', () => {
    const today = new Date(2026, 11, 5, 9, 30).toISOString();
    const yesterday = new Date(2026, 11, 4, 9, 30).toISOString();
    expect(whenLabel(today, now)).toBe(timeLabel(today));
    expect(whenLabel(yesterday, now)).toBe(`yesterday, ${timeLabel(yesterday)}`);
  });
});
