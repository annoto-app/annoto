// The Weekly review (docs/weekly-review.md): a week, from the day weeks start on (Settings › General), read back from what
// the workspace already holds. Pure: the view gathers the inputs (useWeekReview).
import type { AnnotoObject } from '../../types/domain';
import type { TaskItem } from '../tasks/types';
import { addDays, firstOfWeek, isoDayOf, isoWeek, type FirstWeekday } from '../date/day';

const DAYS_IN_WEEK = 7;

/**
 * The Monday of the week holding `iso`: the week's name, in a tab, a link or the note kept of it, whichever day weeks
 * start on. A Sunday that starts its week goes with the Monday after it.
 */
export function weekOf(iso: string, first: FirstWeekday): string {
  return addDays(firstOfWeek(iso, first), 1 - first);
}

/** The week's seven days from its first, `start`. */
export function weekDays(start: string): string[] {
  return Array.from({ length: DAYS_IN_WEEK }, (_, i) => addDays(start, i));
}

/** The last day of the week starting `start`. */
export const weekEnd = (start: string): string => addDays(start, DAYS_IN_WEEK - 1);

const RANGE = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const utc = (iso: string): Date => new Date(`${iso}T00:00:00Z`);

/** 'Week 49' and 'Nov 30 – Dec 6, 2026' for the week starting `start`, a Monday or a Sunday (numbered as its Monday is). */
export function weekTitle(start: string): { week: string; range: string } {
  return { week: `Week ${isoWeek(addDays(start, 1))}`, range: RANGE.formatRange(utc(start), utc(weekEnd(start))) };
}

/** The week (its Monday) the Home offers to review: this one on a Friday, the last one on a Monday; none on other days. */
export function reviewableWeek(today: string): string | null {
  const weekday = utc(today).getUTCDay();
  if (weekday === 5) return addDays(today, -4);
  if (weekday === 1) return addDays(today, -DAYS_IN_WEEK);
  return null;
}

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** "9 to-dos done, 2 overdue, 4 meetings with 3 people and 5 new notes.": the week in one sentence, zero parts left out. */
export function weekSentence(c: { done: number; overdue: number; meetings: number; people: number; created: number }): string {
  const parts = [
    c.done ? `${count(c.done, 'to-do', 'to-dos')} done` : '',
    c.overdue ? `${c.overdue} overdue` : '',
    c.meetings ? count(c.meetings, 'meeting', 'meetings') + (c.people ? ` with ${count(c.people, 'person', 'people')}` : '') : '',
    c.created ? count(c.created, 'new note', 'new notes') : '',
  ].filter(Boolean);
  if (parts.length === 0) return 'A quiet week: nothing dated, met or written.';
  return `${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]}.`;
}

const inWeek = (start: string) => (day: string | null | undefined): day is string => !!day && day >= start && day <= weekEnd(start);

// ── To-dos ──────────────────────────────────────────────────────────────────

/** A done row: a repeating to-do ticked on several days of the week is one row, `times` > 1. */
export interface DoneTask {
  task: TaskItem;
  times: number;
}

export interface TaskReview {
  done: DoneTask[];
  /** Dated in the week before today, not done. */
  overdue: TaskItem[];
  /** Dated in the week from today on, not done. */
  open: TaskItem[];
}

const byDate = (a: TaskItem, b: TaskItem): number => (a.date ?? '').localeCompare(b.date ?? '');

/**
 * The week's to-dos: every one dated in it (its date, or its daily note's day). A to-do keeps no time it was ticked,
 * so "done this week" means done and dated in the week; one with no date is left out. A repeating to-do leaves each
 * done occurrence behind under the same text (lib/editor/repeatTodo), so those are counted on one row; its next
 * occurrence is the only open one, so it counts once there.
 */
export function reviewTasks(tasks: TaskItem[], start: string, today: string): TaskReview {
  const dated = tasks.filter((t) => inWeek(start)(t.date)).sort(byDate);
  const series = new Map<string, DoneTask>();
  for (const t of dated.filter((x) => x.state === 'done')) {
    const key = `${t.objectId}\u0000${t.text}`;
    const seen = series.get(key);
    series.set(key, seen ? { task: t, times: seen.times + 1 } : { task: t, times: 1 });
  }
  const notDone = dated.filter((t) => t.state !== 'done');
  return {
    done: [...series.values()],
    overdue: notDone.filter((t) => (t.date ?? '') < today),
    open: notDone.filter((t) => (t.date ?? '') >= today),
  };
}

// ── Notes ───────────────────────────────────────────────────────────────────

export interface EditedNote {
  object: AnnotoObject;
  /** Days of the week it was edited on. */
  days: number;
  /** Its last edit in the week, ISO. */
  lastAt: string;
}

export interface NoteReview {
  /** Made in the week, newest first. */
  created: AnnotoObject[];
  /** Made before the week and edited in it, the most days first. */
  edited: EditedNote[];
}

/**
 * Notes made and worked on in the week. `editTimes` are the times a note was saved that the version history kept
 * (lib/db/VersionRepo, one per editing session, at least one a day for a month); with the note's last edit they say
 * on how many days of the week it was edited. `skip`: what the review lists elsewhere or never (daily notes,
 * meetings, unfiled captures).
 */
export function reviewNotes(objects: AnnotoObject[], editTimes: { objectId: string; at: string }[], start: string, skip: (o: AnnotoObject) => boolean): NoteReview {
  const week = inWeek(start);
  const day = (at: string): string => isoDayOf(new Date(at));
  const kept = objects.filter((o) => !skip(o));
  const created = kept.filter((o) => week(day(o.createdAt))).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const times = new Map<string, string[]>();
  for (const { objectId, at } of editTimes) times.set(objectId, [...(times.get(objectId) ?? []), at]);
  const edited = kept
    .filter((o) => day(o.createdAt) < start)
    .map((object): EditedNote | null => {
      const stamps = [object.updatedAt, ...(times.get(object.id) ?? [])].filter((at) => week(day(at)));
      if (stamps.length === 0) return null;
      return { object, days: new Set(stamps.map(day)).size, lastAt: stamps.reduce((a, b) => (a > b ? a : b)) };
    })
    .filter((n): n is EditedNote => n !== null)
    .sort((a, b) => b.days - a.days || b.lastAt.localeCompare(a.lastAt));
  return { created, edited };
}

/** The bounds of the week as instants, for the saves the version history kept: local midnight to local midnight. */
export function weekInstants(start: string): { from: string; to: string } {
  const at = (iso: string): string => {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d).toISOString();
  };
  return { from: at(start), to: at(addDays(start, DAYS_IN_WEEK)) };
}
