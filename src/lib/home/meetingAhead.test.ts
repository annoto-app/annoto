import { describe, it, expect } from 'vitest';
import { dayMeetings, type MeetingRow } from '../calendar/today';
import type { CalendarView } from '../calendar/client';
import { askData, feed } from './fixtures';
import { firstNames, isSoon, meetingAhead, meetingWhen, openBetween, waitingNames } from './meetingAhead';

const DAY = '2026-10-19';
const at = (h: number, m = 0) => new Date(2026, 9, 19, h, m);
const CALS: CalendarView[] = [{ id: 'work', name: 'Work', color: 'blue', host: 'calendar.example.com', address: null }];
type Slot = [title: string, from: [number, number?], to: [number, number?]];
const SLOTS: Slot[] = [['sync', [10], [10, 30]], ['one', [14, 30], [15, 15]], ['review', [17], [18]]];
const rows = (now: Date, slots = SLOTS): MeetingRow[] => dayMeetings(slots.map(([title, from, to]) => ({
  key: title, calendarId: 'work', start: at(...from).toISOString(), end: at(...to).toISOString(), allDay: false, title, location: null, description: null, attendees: [], videoUrl: null,
})), CALS, DAY, now).meetings;
const shown = (now: Date, slots?: Slot[]) => {
  const { meeting, then, left } = meetingAhead(rows(now, slots), now);
  return [meeting?.occ.key ?? null, then.map((r) => r.occ.key), left];
};

describe('meetingAhead', () => {
  it('shows the next meeting, then the one under way, and none when all are over', () => {
    expect(shown(at(8, 30))).toEqual(['sync', ['one', 'review'], 3]);
    expect(shown(at(10, 10))).toEqual(['sync', ['one', 'review'], 3]);
    expect(shown(at(12))).toEqual(['one', ['review'], 2]);
    expect(shown(at(18, 30))).toEqual([null, [], 0]);
  });

  it('back to back, moves on to the next one five minutes before it starts', () => {
    const slots: Slot[] = [['first', [10], [11]], ['second', [11], [12]]];
    expect(shown(at(10, 54), slots)).toEqual(['first', ['second'], 2]);
    expect(shown(at(10, 55), slots)).toEqual(['second', ['first'], 2]);
  });

  it('of two under way, shows the one that started last', () => {
    expect(shown(at(10, 40), [['long', [9], [12]], ['short', [10, 30], [11]]])).toEqual(['short', ['long'], 2]);
  });
});

describe('meetingWhen', () => {
  const when = (now: Date) => meetingWhen(meetingAhead(rows(now), now).meeting!, now);
  it('counts down to the start, then says until when it runs', () => {
    expect(when(at(8, 30))).toEqual({ at: '10:00', note: 'in 1 h 30 min' });
    expect(when(at(9))).toEqual({ at: '10:00', note: 'in 1 h' });
    expect(when(new Date(2026, 9, 19, 9, 59, 40))).toEqual({ at: '10:00', note: 'in 1 min' });
    expect(when(at(14, 40))).toEqual({ at: 'Now', note: 'until 15:15' });
  });

  it('is soon from ten minutes before, and while it runs', () => {
    const soon = (now: Date) => isSoon(meetingAhead(rows(now), now).meeting!, now);
    expect([at(9, 49), at(9, 50), at(10, 5)].map(soon)).toEqual([false, true, true]);
  });
});

describe('openBetween', () => {
  const NOW = at(10);
  const items = [
    feed('ada', askData(), { who: 'Ada  Lovelace' }),
    feed('sam', { ...askData(), kind: 'owed' } as ReturnType<typeof askData>, { who: 'sam lee' }),
    feed('noor', askData(), { who: 'Noor Haddad' }),
    feed('later', askData(), { who: 'Ada Lovelace', snoozedUntil: at(23).toISOString() }),
    feed('none', askData()),
  ];

  it('takes what each side waits for, from the people in the meeting only, leaving out snoozed rows', () => {
    const { asks, owed } = openBetween(items, ['Ada Lovelace', 'Sam Lee'], NOW);
    expect([asks.map((i) => i.id), owed.map((i) => i.id)]).toEqual([['ada'], ['sam']]);
    expect(openBetween(items, [], NOW)).toEqual({ asks: [], owed: [] });
  });

  it('names one or two people, and counts more', () => {
    const [ada, sam, noor] = items;
    expect([firstNames([ada]), firstNames([ada, ada, sam]), firstNames([ada, sam, noor])]).toEqual(['Ada', 'Ada and sam', '3 people']);
    expect([waitingNames([ada, ada]), waitingNames([ada, noor])]).toEqual(['Ada is', 'Ada and Noor are']);
  });
});
