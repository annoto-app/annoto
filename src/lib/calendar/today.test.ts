import { describe, it, expect } from 'vitest';
import { dayMeetings, meetingsRead, peopleLine, staleLine } from './today';
import type { Occurrence } from './types';
import type { CalendarView } from './client';
import type { CalendarStatus } from '../db/CalendarRepo';

/** A local wall-clock time on 2026-10-<day>, as an ISO instant. */
const at = (day: number, h: number, m = 0) => new Date(2026, 9, day, h, m).toISOString();
const occ = (key: string, start: string, end: string, extra: Partial<Occurrence> = {}): Occurrence => ({
  key, calendarId: 'work', start, end, allDay: false, title: key, location: null, description: null, attendees: [], videoUrl: null, ...extra,
});
const CALS: CalendarView[] = [
  { id: 'work', name: 'Work', color: 'blue', host: 'calendar.google.com', address: null },
  { id: 'home', name: 'Personal', color: 'green', host: 'calendar.google.com', address: null },
];
const TODAY = '2026-10-19';
const NOW = new Date(2026, 9, 19, 10, 40);

describe('dayMeetings', () => {
  it('orders meetings by start; marks past, running and next, with minutes to the next one', () => {
    const { meetings } = dayMeetings([
      occ('noon', at(19, 11), at(19, 12)),
      occ('standup', at(19, 9, 30), at(19, 9, 45)),
      occ('running', at(19, 10), at(19, 11)),
      occ('later', at(19, 15), at(19, 16)),
    ], CALS, TODAY, NOW);
    expect(meetings.map((m) => [m.occ.key, m.time, m.past, m.now, m.next])).toEqual([
      ['standup', '09:30–09:45', true, false, false],
      ['running', '10:00–11:00', false, true, false],
      ['noon', '11:00–12:00', false, false, true],
      ['later', '15:00–16:00', false, false, false],
    ]);
    expect(meetings[0]).toMatchObject({ color: 'blue' });
  });

  it('another day has no past, running or next', () => {
    const { meetings } = dayMeetings([occ('a', at(20, 9), at(20, 10))], CALS, '2026-10-20', NOW);
    expect(meetings[0]).toMatchObject({ past: false, now: false, next: false });
  });

  it("shows the same meeting in two calendars once, in the first calendar's colour", () => {
    const { meetings } = dayMeetings([occ('m', at(19, 11), at(19, 12), { calendarId: 'home' }), occ('m', at(19, 11), at(19, 12))], CALS, TODAY, NOW);
    expect(meetings.map((m) => m.color)).toEqual(['blue']);
  });

  it('a meeting across midnight keeps its real times on both days', () => {
    const late = occ('late', at(19, 23, 30), at(20, 0, 30));
    expect(dayMeetings([late], CALS, TODAY, NOW).meetings[0].time).toBe('23:30–00:30');
    expect(dayMeetings([late], CALS, '2026-10-20', NOW).meetings[0].time).toBe('23:30–00:30');
  });

  it('puts all-day events apart, and drops occurrences of a calendar that is gone', () => {
    const r = dayMeetings([occ('trip', '2026-10-19', '2026-10-20', { allDay: true, calendarId: 'home' }), occ('ghost', at(19, 9), at(19, 10), { calendarId: 'gone' })], CALS, TODAY, NOW);
    expect(r.allDay.map((c) => [c.occ.key, c.color])).toEqual([['trip', 'green']]);
    expect(r.meetings).toEqual([]);
  });
});

describe('peopleLine', () => {
  it('names up to three, then "N more", then the size of a big group; else the place', () => {
    expect(peopleLine(['Tom', 'Sam Rivera', 'Marco'], null)).toBe('Tom, Sam Rivera, Marco');
    expect(peopleLine(['Tom', 'Sam', 'Marco', 'Ada'], null)).toBe('Tom, 3 more');
    expect(peopleLine(Array.from({ length: 9 }, (_, i) => (i === 0 ? 'Tom' : `P${i}`)), null)).toBe('Tom · 9 people');
    expect(peopleLine([], 'City Gym')).toBe('City Gym');
    expect(peopleLine([], null)).toBeNull();
  });
  it('shows a link-only place as its host, not the raw URL', () => {
    expect(peopleLine([], 'https://www.example.com/rooms/abc-defg?pwd=1')).toBe('example.com');
  });
});

describe('staleLine', () => {
  const status = (lastSuccessAt: string | null, error: string | null) => ({ work: { calendarId: 'work', lastAttemptAt: NOW.toISOString(), lastSuccessAt, error, eventCount: 3 } });
  const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3600e3).toISOString();

  it('speaks up when a calendar failed or has not updated for over an hour', () => {
    expect(staleLine(CALS, status(hoursAgo(2), 'No connection'), NOW)).toEqual({ text: "Work calendar couldn't update · showing 2 h ago" });
    expect(staleLine(CALS, status(hoursAgo(1.5), null), NOW)).toEqual({ text: "Work calendar couldn't update · showing 1 h ago" });
    expect(staleLine(CALS, status(null, 'Not a calendar file'), NOW)).toEqual({ text: "Work calendar couldn't update" });
  });

  it('stays quiet when every calendar is fresh or not fetched yet', () => {
    expect(staleLine(CALS, status(hoursAgo(0.5), null), NOW)).toBeNull();
    expect(staleLine(CALS, {}, NOW)).toBeNull();
  });
});

describe('meetingsRead', () => {
  const work = [{ id: 'work' }] as CalendarView[];
  const fetched = { work: {} } as unknown as Record<string, CalendarStatus>;

  it('waits for the day, and for a calendar never fetched yet', () => {
    expect(meetingsRead(undefined, work, fetched, [])).toBeNull();
    expect(meetingsRead([], work, {}, [])).toBeNull();
    expect(meetingsRead([], work, fetched, [])).toEqual([]);
  });

  it('has nothing to wait for without calendars, as on the phone', () => {
    expect(meetingsRead([], [], {}, [])).toEqual([]);
  });
});
