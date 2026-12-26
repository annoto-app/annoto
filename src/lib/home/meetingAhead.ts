import { nameKey } from '../calendar/meetingPeople';
import type { MeetingRow } from '../calendar/today';
import { isSnoozed } from '../feed/snooze';
import type { FeedItem } from '../feed/types';

const MINUTE = 60_000;
/** Back to back: this close to the next meeting, it takes the place of the one ending. */
const HANDOVER_MS = 5 * MINUTE;
/** From here on, joining is the thing to do. */
const SOON_MS = 10 * MINUTE;

export interface MeetingAhead {
  /** The one meeting to show: under way, else the next today; null when none is left. */
  meeting: MeetingRow | null;
  /** The others still to come or under way, in order. */
  then: MeetingRow[];
  /** Meetings not over yet, the shown one included. */
  left: number;
}

const startOf = (r: MeetingRow): number => Date.parse(r.occ.start);

/** The meeting the Home shows out of today's (lib/calendar/today dayMeetings, in start order). */
export function meetingAhead(rows: MeetingRow[], now: Date): MeetingAhead {
  const ahead = rows.filter((r) => !r.past);
  const next = ahead.find((r) => r.next);
  // Of two under way, the one that started last is the one to be in.
  const running = ahead.filter((r) => r.now).at(-1);
  const handover = next !== undefined && startOf(next) - now.getTime() <= HANDOVER_MS;
  const meeting = (handover ? next : running ?? next) ?? null;
  return { meeting, then: ahead.filter((r) => r !== meeting), left: ahead.length };
}

/** When the shown meeting is, in two parts: 'Now' and 'until 15:15', or '10:00' and 'in 1 h 30 min'. */
export function meetingWhen(row: MeetingRow, now: Date): { at: string; note: string } {
  const [from, to] = row.time.split('–');
  if (row.now) return { at: 'Now', note: `until ${to}` };
  const minutes = Math.max(1, Math.ceil((startOf(row) - now.getTime()) / MINUTE));
  const [h, m] = [Math.floor(minutes / 60), minutes % 60];
  return { at: from, note: `in ${[h ? `${h} h` : '', m ? `${m} min` : ''].filter(Boolean).join(' ')}` };
}

/** Under way or about to start. */
export const isSoon = (row: MeetingRow, now: Date): boolean => startOf(row) - now.getTime() <= SOON_MS;

export interface Between {
  /** What the meeting's people wait on you for, and what you wait on them for. */
  asks: FeedItem[];
  owed: FeedItem[];
}

/** What is open between you and `names`, from the rows of Waiting on you and Waiting on others. */
export function openBetween(items: readonly FeedItem[], names: readonly string[], now: Date): Between {
  const people = new Set(names.map(nameKey));
  const theirs = items.filter((i) => i.status === 'open' && i.who !== null && people.has(nameKey(i.who)) && !isSnoozed(i, now));
  return { asks: theirs.filter((i) => i.data.kind === 'ask'), owed: theirs.filter((i) => i.data.kind === 'owed') };
}

const namesIn = (items: readonly FeedItem[]): string[] => [...new Set(items.map((i) => i.who!.trim().split(/\s+/)[0]))];

/** 'Ada', 'Ada and Sam' or '3 people': first names, as you would say it. */
export function firstNames(items: readonly FeedItem[]): string {
  const names = namesIn(items);
  return names.length > 2 ? `${names.length} people` : names.join(' and ');
}

/** The same with its verb: 'Ada is', 'Ada and Sam are'. */
export const waitingNames = (items: readonly FeedItem[]): string => `${firstNames(items)} ${namesIn(items).length === 1 ? 'is' : 'are'}`;
