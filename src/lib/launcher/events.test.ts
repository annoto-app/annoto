import { describe, expect, it } from 'vitest';
import type { CalendarView } from '../calendar/client';
import type { Occurrence } from '../calendar/types';
import { eventAct, eventsAt, eventWhen, upcoming, type LauncherEvent } from './events';

const NOW = new Date(2026, 9, 19, 10, 0); // a Monday
const TODAY = '2026-10-19';
const CALENDARS: CalendarView[] = [{ id: 'work', name: 'Work', color: 'blue', host: 'calendar.example.com', address: null }];
const at = (day: number, h: number, m = 0) => new Date(2026, 9, day, h, m).toISOString();
const occ = (key: string, start: string, end: string, extra: Partial<Occurrence> = {}): Occurrence => ({
  key, calendarId: 'work', start, end, allDay: false, title: key, location: null, description: 'Long invite text', attendees: [], videoUrl: null, ...extra,
});
const keys = (events: LauncherEvent[]) => events.map((e) => e.row.occ.key);
const CALL = { videoUrl: 'https://meet.google.com/abc-defg-hij' };

describe('upcoming', () => {
  it('lists what is not over yet, today first, then the days after it', () => {
    const days = {
      [TODAY]: [occ('over', at(19, 8), at(19, 9)), occ('later', at(19, 15), at(19, 16)), occ('running', at(19, 9, 30), at(19, 10, 30))],
      '2026-10-22': [occ('thursday', at(22, 9), at(22, 10))],
    };
    expect(keys(upcoming(days, CALENDARS, NOW))).toEqual(['running', 'later', 'thursday']);
  });

  it('lists an event that runs past midnight once', () => {
    const night = occ('night', at(19, 22), at(20, 2));
    expect(keys(upcoming({ [TODAY]: [night], '2026-10-20': [night] }, CALENDARS, NOW))).toEqual(['night']);
  });

  it("leaves the invite's text behind", () => {
    expect(upcoming({ [TODAY]: [occ('later', at(19, 15), at(19, 16))] }, CALENDARS, NOW)[0].row.occ.description).toBeNull();
  });
});

describe('eventsAt', () => {
  const events = upcoming({ [TODAY]: [occ('first', at(19, 9, 30), at(19, 10, 30)), occ('second', at(19, 10, 30), at(19, 11))] }, CALENDARS, NOW);

  it('brings a list from the last opening up to date', () => {
    const [only, ...rest] = eventsAt(events, new Date(2026, 9, 19, 10, 40));
    expect(rest).toEqual([]);
    expect(only.row).toMatchObject({ now: true, occ: { key: 'second' } });
  });

  it('back to back, the meeting about to start leads the one ending, as on the Home', () => {
    expect(keys(eventsAt(events, new Date(2026, 9, 19, 10, 20)))).toEqual(['first', 'second']);
    expect(keys(eventsAt(events, new Date(2026, 9, 19, 10, 26)))).toEqual(['second', 'first']);
  });
});

describe('eventWhen', () => {
  const when = (day: number, h: number) => eventWhen(eventsAt(upcoming({ [`2026-10-${day}`]: [occ('x', at(day, h), at(day, h + 1))] }, CALENDARS, NOW), NOW)[0], NOW);

  it('counts down today and names the other days', () => {
    expect(when(19, 12)).toEqual({ at: '12:00', note: 'in 2 h' });
    expect(when(19, 10)).toEqual({ at: 'Now', note: 'until 11:00' });
    expect(when(20, 9)).toEqual({ at: '09:00', note: 'Tomorrow' });
    expect(when(22, 9)).toEqual({ at: '09:00', note: 'Thu, Oct 22' });
  });
});

describe('eventAct', () => {
  const act = (start: string, extra: Partial<Occurrence>) => eventAct(upcoming({ [TODAY]: [occ('x', start, at(19, 18), extra)] }, CALENDARS, NOW)[0], NOW);

  it('joins a call only once it is about to start: joining also records', () => {
    expect(act(at(19, 10, 8), CALL)).toBe('join');
    expect(act(at(19, 15), CALL)).toBe('notes');
  });

  it('opens the notes of a meeting with people, and the day of anything else', () => {
    expect(act(at(19, 10, 8), { attendees: [{ name: 'Ada Lovelace', email: null }] })).toBe('notes');
    expect(act(at(19, 13), {})).toBe('day');
  });
});
