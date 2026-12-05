// The Home's morning nudge (docs/home.md#morning-nudge): at most one notification a day, at the time the person set,
// and only when something needs them that day: an ask or a promise due that day, or someone they have waited on for
// FOLLOW_UP_DAYS (then again each week). Built from the feed's open rows (muted ones are already left out); the
// reminder clock (scheduler.ts) tells it like a to-do's, with Snooze. Pure.
import { isThread, type FeedItem } from '../feed/types';
import { isSnoozed } from '../feed/snooze';
import { addDays, isoDayOf } from '../date/day';
import { dueMoment } from '../tasks/time';
import { formatDueLabel } from '../tasks/format';
import type { Reminder } from './schedule';

/** The nudge's id in the reminder clock and in the notification's click. */
export const HOME_NUDGE = 'home-nudge';
/** Waiting on someone this many days earns a nudge to follow up... */
export const FOLLOW_UP_DAYS = 3;
/** ...and again every this many days after, while it is still open. */
const FOLLOW_UP_EVERY = 7;
const NAMES = 3;
const DAY_MS = 86_400_000;

/** Whole days from one YYYY-MM-DD to another (date-only, so no clock change shifts it). */
const daysBetween = (from: string, to: string): number => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

function followUpOn(item: FeedItem, day: string): boolean {
  const asked = isThread(item.data) ? item.data.askedAt : null;
  const waited = daysBetween(isoDayOf(new Date(asked ?? item.occurredAt)), day);
  return waited >= FOLLOW_UP_DAYS && (waited - FOLLOW_UP_DAYS) % FOLLOW_UP_EVERY === 0;
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function nudgeOn(items: readonly FeedItem[], day: string, today: string, at: string): Reminder | null {
  const when = dueMoment(day, at);
  // What is still open at the nudge's time: a row snoozed past it stays quiet.
  const awake = items.filter((i) => i.status === 'open' && isThread(i.data) && !isSnoozed(i, when));
  const due = awake.filter((i) => i.data.kind === 'ask' && i.due === day);
  const owed = awake.filter((i) => i.data.kind === 'owed' && followUpOn(i, day));
  if (!due.length && !owed.length) return null;
  const title = [due.length ? count(due.length, 'thing due today', 'things due today') : '', owed.length ? count(owed.length, 'follow-up', 'follow-ups') : '']
    .filter(Boolean).join(' · ');
  const lines = [...due.map((i) => `${i.title}${i.who ? ` (${i.who})` : ''}`), ...owed.map((i) => `Follow up with ${i.who ?? 'them'}: ${i.title}`)];
  const more = lines.length - NAMES;
  return {
    key: `${HOME_NUDGE}@${day}`,
    taskId: HOME_NUDGE,
    objectId: '',
    text: title,
    sourceTitle: 'Home',
    at: when.getTime(),
    due: formatDueLabel(day, today, at),
    body: `${lines.slice(0, NAMES).join('; ')}${more > 0 ? ` and ${more} more` : ''}`,
  };
}

/**
 * The nudges of today and tomorrow, from the rows as they are now: tomorrow's is ready if Annoto stays open past
 * midnight with nothing changing. `at` is the time of day, HH:MM.
 */
export function homeNudges(items: readonly FeedItem[], today: string, at: string): Reminder[] {
  return [today, addDays(today, 1)].flatMap((day) => nudgeOn(items, day, today, at) ?? []);
}
