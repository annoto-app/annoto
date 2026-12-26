// The end of the day on the Home (docs/home.md#the-end-of-the-day): what got done, when the evening starts, and what
// tomorrow holds.
import type { MeetingRow } from '../calendar/today';
import { isoDayOf } from '../date/day';
import type { FeedItem } from '../feed/types';
import type { TaskItem } from '../tasks/types';

/** From this hour, once no meeting is under way or to come... */
const EVENING_HOUR = 17;
/** ...and from this one whatever the calendar says. */
const LATE_HOUR = 20;

/** Whether the day is winding down; `left`: today's meetings not over yet. */
export function isEvening(now: Date, left: number): boolean {
  const hour = now.getHours();
  return hour >= LATE_HOUR || (hour >= EVENING_HOUR && left === 0);
}

// ── What got done ───────────────────────────────────────────────────────────

const DONE_KEY = 'annoto.home.doneToday';

function readLog(): { day: string; ids: string[] } | null {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(DONE_KEY) ?? 'null');
    if (!v || typeof v !== 'object') return null;
    const { day, ids } = v as Record<string, unknown>;
    return typeof day === 'string' && Array.isArray(ids) ? { day, ids: ids.filter((x): x is string => typeof x === 'string') } : null;
  } catch {
    return null;
  }
}

/** The to-dos this device saw go to done on `today`. */
export function loggedDone(today: string): string[] {
  const log = readLog();
  return log?.day === today ? log.ids : [];
}

/**
 * Keeps the to-dos that went to done between two reads of the workspace, wherever they were ticked. A to-do keeps no
 * time it was done, so without this an overdue one ticked today would not count as today's work.
 * ponytail: kept on this device, for today only; a tick on another device counts when it syncs while Annoto is open.
 */
export function logDone(before: readonly TaskItem[], after: readonly TaskItem[], today: string): void {
  if (before.length === 0) return; // the first read after a start: nothing was ticked, it was loaded
  const open = new Set(before.filter((t) => t.state !== 'done').map((t) => t.taskId));
  const ticked = after.filter((t) => t.state === 'done' && open.has(t.taskId)).map((t) => t.taskId);
  if (ticked.length === 0) return;
  try {
    localStorage.setItem(DONE_KEY, JSON.stringify({ day: today, ids: [...new Set([...loggedDone(today), ...ticked])] }));
  } catch (e) {
    console.warn('Annoto could not save what was done today.', e);
  }
}

export interface DoneToday {
  /** To-dos ticked today (`logged`), or done and dated today. */
  todos: TaskItem[];
  /** Asks and tracker tasks marked done today. */
  items: FeedItem[];
}

export function doneToday(tasks: readonly TaskItem[], logged: readonly string[], closed: readonly FeedItem[], today: string): DoneToday {
  const ids = new Set(logged);
  return {
    todos: tasks.filter((t) => t.state === 'done' && (t.date === today || ids.has(t.taskId))),
    items: closed.filter((i) => i.status === 'dismissed' && i.closedAt !== null && isoDayOf(new Date(i.closedAt)) === today),
  };
}

/** What got done, in names: 'Reply to Maya', or 'Maya: Send the headcount' for an ask. */
export function doneNames(done: DoneToday): string[] {
  return [...done.todos.map((t) => t.text || 'Untitled'), ...done.items.map((i) => (i.who ? `${i.who}: ${i.title}` : i.title))];
}

// ── Tomorrow ────────────────────────────────────────────────────────────────

/** Tomorrow in a few words: 'Weekly planning at 09:30 and 2 to-dos'; null when nothing is on it yet. */
export function tomorrowText(meetings: readonly MeetingRow[], todos: number): string | null {
  const first = meetings[0];
  const at = first?.time.split('–')[0];
  const parts = [
    first ? (meetings.length === 1 ? `${first.occ.title} at ${at}` : `${meetings.length} meetings, the first at ${at}`) : '',
    todos ? `${todos} ${todos === 1 ? 'to-do' : 'to-dos'}` : '',
  ].filter(Boolean);
  return parts.length ? parts.join(meetings.length > 1 ? ', and ' : ' and ') : null;
}
