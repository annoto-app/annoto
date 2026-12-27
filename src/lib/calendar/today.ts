import type { Occurrence } from './types';
import type { CalendarView } from './client';
import type { CalendarStatus } from '../db/CalendarRepo';
import { isoDayOf } from '../date/day';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** Up to this many names are listed; past `GROUP` people, only the first and the count. */
const NAMED = 3;
const GROUP = 8;

/** One timed meeting of a day, ready to show (spec 2026-10-19 §4.3). */
export interface MeetingRow {
  occ: Occurrence;
  color: string;
  /** '11:00–12:00', 24-hour local. */
  time: string;
  people: string | null;
  past: boolean;
  now: boolean;
  next: boolean;
}

export interface AllDayChip { occ: Occurrence; color: string }

/** With people, or on a call: a meeting, which gets a note. Anything else on a calendar (a lunch, a class) is an event. */
export const isMeeting = (occ: Occurrence): boolean => !occ.allDay && (occ.attendees.length > 0 || occ.videoUrl !== null);

const hhmm = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/** Who the meeting is with, else where: "Tom, Sam Rivera, Marco" · "Tom, 3 more" · "Tom · 9 people". */
/** A place to read: a link becomes its host ('example.com'), anything else stays as typed. */
function placeLabel(location: string): string {
  try {
    const url = new URL(location.trim());
    return /^https?:$/.test(url.protocol) ? url.hostname.replace(/^www\./, '') : location;
  } catch {
    return location;
  }
}

export function peopleLine(attendees: string[], location: string | null): string | null {
  const [first] = attendees;
  if (!first) return location && placeLabel(location);
  if (attendees.length <= NAMED) return attendees.join(', ');
  if (attendees.length <= GROUP) return `${first}, ${attendees.length - 1} more`;
  return `${first} · ${attendees.length} people`;
}

/**
 * A day's meetings from every calendar: all-day events apart, timed ones in start order, the
 * same meeting in two calendars once (the first calendar's colour), and — on today — which
 * ones are past, running and next.
 */
export function dayMeetings(occs: Occurrence[], calendars: CalendarView[], day: string, now: Date): { allDay: AllDayChip[]; meetings: MeetingRow[] } {
  const order = new Map(calendars.map((c, i) => [c.id, i]));
  const seen = new Set<string>();
  const kept = occs
    .filter((o) => order.has(o.calendarId))
    .sort((a, b) => a.start.localeCompare(b.start) || order.get(a.calendarId)! - order.get(b.calendarId)!)
    .filter((o) => {
      const id = `${o.key}|${o.start}`;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  const colorOf = (o: Occurrence) => calendars[order.get(o.calendarId)!].color;

  const isToday = day === isoDayOf(now);
  const t = now.getTime();
  const nextKey = isToday ? kept.find((o) => !o.allDay && Date.parse(o.start) > t) : undefined;
  const meetings = kept.filter((o) => !o.allDay).map((o): MeetingRow => {
    const start = Date.parse(o.start);
    const end = Date.parse(o.end);
    return {
      occ: o,
      color: colorOf(o),
      time: `${hhmm(o.start)}–${hhmm(o.end)}`,
      people: peopleLine(o.attendees.map((a) => a.name), o.location),
      past: isToday && end <= t,
      now: isToday && start <= t && t < end,
      next: o === nextKey,
    };
  });
  return { allDay: kept.filter((o) => o.allDay).map((occ) => ({ occ, color: colorOf(occ) })), meetings };
}

/** The day's meetings once they are known; null before: the day is not loaded, or a calendar was never fetched yet (a fetch
 *  that failed counts, so being offline does not wait for ever). */
export const meetingsRead = (occs: Occurrence[] | undefined, calendars: CalendarView[], statuses: Record<string, CalendarStatus>, rows: MeetingRow[]): MeetingRow[] | null =>
  (occs === undefined || calendars.some((c) => !statuses[c.id]) ? null : rows);

/** How long ago, short: '3 min', '2 h', '1 d'. */
export const ageText = (ms: number) => (ms < HOUR ? `${Math.max(1, Math.floor(ms / MINUTE))} min` : ms < 24 * HOUR ? `${Math.floor(ms / HOUR)} h` : `${Math.floor(ms / (24 * HOUR))} d`);

/** One line when a calendar failed or has not updated for over an hour (spec §4.3); null when all is fresh. */
export function staleLine(calendars: CalendarView[], statuses: Record<string, CalendarStatus>, now: Date): { text: string } | null {
  for (const c of calendars) {
    const s = statuses[c.id];
    if (!s) continue;
    const since = s.lastSuccessAt ? now.getTime() - Date.parse(s.lastSuccessAt) : null;
    if (!s.error && since !== null && since <= HOUR) continue;
    return { text: since === null ? `${c.name} calendar couldn't update` : `${c.name} calendar couldn't update · showing ${ageText(since)} ago` };
  }
  return null;
}
