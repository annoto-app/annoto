import type { CalendarView } from '../calendar/client';
import { dayMeetings, isMeeting, type MeetingRow } from '../calendar/today';
import type { Occurrence } from '../calendar/types';
import { addDays, isoDayOf, shortDate } from '../date/day';
import { isSoon, meetingAhead, meetingWhen } from '../home/meetingAhead';

/** A week, so that Friday evening still shows Monday morning. */
const DAYS_AHEAD = 7;

/** A timed event still ahead, on the day it is listed under. */
export interface LauncherEvent {
  day: string;
  row: MeetingRow;
}

const startOf = (e: LauncherEvent): number => Date.parse(e.row.occ.start);

/** The days the launcher reads events from, today first. */
export const daysAhead = (now: Date): string[] => Array.from({ length: DAYS_AHEAD }, (_, i) => addDays(isoDayOf(now), i));

/** What is not over yet in the days ahead, in order. */
export function upcoming(days: Record<string, Occurrence[]>, calendars: CalendarView[], now: Date): LauncherEvent[] {
  // The invite's text stays behind: the launcher shows none of it, and it can be long.
  const ahead = daysAhead(now).flatMap((day) =>
    dayMeetings(days[day] ?? [], calendars, day, now).meetings
      .filter((row) => !row.past)
      .map((row): LauncherEvent => ({ day, row: { ...row, occ: { ...row.occ, description: null } } })));
  // An event that runs past midnight is on both days: the first one keeps it.
  return ahead.filter((e, i) => ahead.findIndex((o) => o.row.occ.key === e.row.occ.key && o.row.occ.start === e.row.occ.start) === i);
}

/** The events as they stand at `now` (the list may be from the last opening), the one to be in or to get ready for first. */
export function eventsAt(events: readonly LauncherEvent[], now: Date): LauncherEvent[] {
  const t = now.getTime();
  const left = events.filter((e) => Date.parse(e.row.occ.end) > t);
  const next = left.find((e) => startOf(e) > t);
  const fresh = left.map((e): LauncherEvent => ({ ...e, row: { ...e.row, now: startOf(e) <= t, next: e === next } }));
  const { meeting } = meetingAhead(fresh.map((e) => e.row), now);
  return [...fresh.filter((e) => e.row === meeting), ...fresh.filter((e) => e.row !== meeting)];
}

/** 'Now' and 'until 11:00', '12:00' and 'in 2 h', '09:00' and 'Tomorrow'. */
export function eventWhen({ day, row }: LauncherEvent, now: Date): { at: string; note: string } {
  const today = isoDayOf(now);
  if (row.now || day === today) return meetingWhen(row, now);
  return { at: row.time.split('–')[0], note: day === addDays(today, 1) ? 'Tomorrow' : shortDate(day) };
}

/** What Enter does with an event, by the Home card's rules: Join opens the call, the note and the recording, so only
 *  when the call is about to start. */
export function eventAct({ row }: LauncherEvent, now: Date): 'join' | 'notes' | 'day' {
  if (row.occ.videoUrl && isSoon(row, now)) return 'join';
  return isMeeting(row.occ) ? 'notes' : 'day';
}
