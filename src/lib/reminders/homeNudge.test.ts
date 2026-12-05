import { describe, expect, it } from 'vitest';
import { FOLLOW_UP_DAYS, HOME_NUDGE, homeNudges } from './homeNudge';
import { askData, feed } from '../home/fixtures';
import { addDays } from '../date/day';
import type { FeedItem } from '../feed/types';

const TODAY = '2026-12-05';
const noon = (day: string) => new Date(`${day}T12:00:00`).toISOString();
const ask = (id: string, extra: Partial<FeedItem> = {}) => feed(id, askData(), { who: 'Maya Chen', ...extra });
const owed = (id: string, askedDay: string, extra: Partial<FeedItem> = {}) =>
  feed(id, askData({ kind: 'owed', askedAt: noon(askedDay) }), { who: 'Sam Lee', title: 'Book the train', ...extra });

describe('homeNudges', () => {
  it('nothing due and no one to follow up: no nudge, so a quiet day stays quiet', () => {
    expect(homeNudges([ask('a', { due: addDays(TODAY, 5) }), owed('o', addDays(TODAY, -1))], TODAY, '09:00')).toEqual([]);
  });

  it('one a day at the set time: what is due that day, and who has kept you waiting the follow-up days', () => {
    const items = [
      ask('a', { title: 'Send the final headcount', due: TODAY }),
      owed('o', addDays(TODAY, -FOLLOW_UP_DAYS)),
    ];
    const [today] = homeNudges(items, TODAY, '09:00');
    expect(today).toMatchObject({
      key: `${HOME_NUDGE}@${TODAY}`, taskId: HOME_NUDGE, at: new Date(`${TODAY}T09:00:00`).getTime(),
      text: '1 thing due today · 1 follow-up',
      body: 'Send the final headcount (Maya Chen); Follow up with Sam Lee: Book the train',
    });
  });

  it('a follow-up comes back each week, not each day', () => {
    const days = (askedDaysAgo: number) => homeNudges([owed('o', addDays(TODAY, -askedDaysAgo))], TODAY, '09:00').map((r) => r.key);
    expect(days(FOLLOW_UP_DAYS + 7)).toContain(`${HOME_NUDGE}@${TODAY}`);
    expect(days(FOLLOW_UP_DAYS + 1)).not.toContain(`${HOME_NUDGE}@${TODAY}`);
  });

  it('tomorrow’s nudge is ready from the same rows', () => {
    const tomorrow = addDays(TODAY, 1);
    expect(homeNudges([ask('a', { due: tomorrow })], TODAY, '08:30').map((r) => r.key)).toEqual([`${HOME_NUDGE}@${tomorrow}`]);
  });

  it('a row closed, or snoozed past the nudge, stays out', () => {
    const items = [
      ask('a', { due: TODAY, status: 'dismissed' }),
      ask('b', { due: TODAY, snoozedUntil: new Date(`${TODAY}T10:00:00`).toISOString() }),
    ];
    expect(homeNudges(items, TODAY, '09:00')).toEqual([]);
    // Snoozed until 8:00, it is back for a 9:00 nudge.
    expect(homeNudges([ask('c', { due: TODAY, snoozedUntil: new Date(`${TODAY}T08:00:00`).toISOString() })], TODAY, '09:00')).toHaveLength(1);
  });

  it('names three and counts the rest', () => {
    const items = ['a', 'b', 'c', 'd', 'e'].map((id) => ask(id, { title: `Task ${id}`, who: null, due: TODAY }));
    const [nudge] = homeNudges(items, TODAY, '09:00');
    expect(nudge.text).toBe('5 things due today');
    expect(nudge.body).toBe('Task a; Task b; Task c and 2 more');
  });
});
