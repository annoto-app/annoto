import { describe, it, expect } from 'vitest';
import { isSnoozed, nextMorning } from './snooze';

describe('snooze', () => {
  it('wakes at 8:00 the next morning, local time, also across a month end', () => {
    expect(new Date(nextMorning(new Date(2026, 9, 19, 23, 30))).getTime()).toBe(new Date(2026, 9, 20, 8).getTime());
    expect(new Date(nextMorning(new Date(2026, 9, 31, 0, 15))).getTime()).toBe(new Date(2026, 10, 1, 8).getTime());
  });

  it('is snoozed until that instant, and not after', () => {
    const until = new Date(2026, 9, 20, 8).toISOString();
    expect(isSnoozed({ snoozedUntil: until }, new Date(2026, 9, 20, 7, 59))).toBe(true);
    expect(isSnoozed({ snoozedUntil: until }, new Date(2026, 9, 20, 8))).toBe(false);
    expect(isSnoozed({ snoozedUntil: null }, new Date(2026, 9, 20, 7))).toBe(false);
  });
});
