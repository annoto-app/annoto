// The Plan's time grid: where blocks sit in a day, in minutes since midnight. Pure, so the drag math is tested here.
import type { Occurrence } from '../calendar/types';
import type { TaskItem } from '../tasks/types';
import { DEFAULT_DURATION, minutesOf } from '../tasks/time';
import { addDays, dateLabel } from '../date/day';

/** Minutes in a day on the grid. ponytail: a 23- or 25-hour day (a clock change) still draws 24 hours. */
export const DAY_MINUTES = 24 * 60;
/** Drags, arrows and resizes move by this many minutes. */
export const SNAP = 15;
/** A free slot is looked for from this time on a day that is not today (9:00). */
export const WORKDAY_START = 9 * 60;
/** Free time is counted until here (18:00). ponytail: fixed 9:00 to 18:00; a setting when someone's day differs. */
export const WORKDAY_END = 18 * 60;

/** A stretch of a day, in minutes since midnight; `end` is exclusive. */
export interface Span { start: number; end: number }

/** A to-do planned on a day of the grid. */
export interface Block { task: TaskItem; day: string; start: number; duration: number }

/** Where a to-do goes: its day, start (minutes) and length (minutes). */
export interface Slot { day: string; start: number; duration: number }

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

/** `minutes` to the nearest SNAP. */
export const snap = (minutes: number): number => Math.round(minutes / SNAP) * SNAP;

/** A start that keeps a `duration`-long block inside the day. */
export const fitStart = (start: number, duration: number): number => clamp(snap(start), 0, DAY_MINUTES - duration);

/** A length from SNAP to what is left of the day after `start`. */
export const fitDuration = (start: number, duration: number): number => clamp(snap(duration), SNAP, DAY_MINUTES - start);

/** The minute at `y` pixels down a day column `height` pixels tall. */
export const minuteAt = (y: number, height: number): number => (height > 0 ? (y / height) * DAY_MINUTES : 0);

/** The slot `slot` moved by `minutes` and `days` (arrow keys): it stays inside its day. */
export function nudged(slot: Slot, minutes: number, shiftDay: (day: string) => string = (d) => d): Slot {
  return { ...slot, day: shiftDay(slot.day), start: fitStart(slot.start + minutes, slot.duration) };
}

/** The slot `slot` made `minutes` longer (or shorter): at least SNAP, never past midnight. */
export function stretched(slot: Slot, minutes: number): Slot {
  return { ...slot, duration: fitDuration(slot.start, slot.duration + minutes) };
}

/** The open and done to-dos planned at a time on each of `days`. */
export function blocksByDay(tasks: TaskItem[], days: string[]): Map<string, Block[]> {
  const out = new Map(days.map((d): [string, Block[]] => [d, []]));
  for (const task of tasks) {
    if (task.kind !== 'todo' || !task.date || !task.time) continue;
    const list = out.get(task.date);
    if (!list) continue;
    const start = minutesOf(task.time);
    list.push({ task, day: task.date, start, duration: Math.min(task.duration ?? DEFAULT_DURATION, DAY_MINUTES - start) });
  }
  return out;
}

/** Midnight of `day` ('yyyy-mm-dd') on this computer's clock, in ms. */
export function localMidnight(day: string): number {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
}

/** A timed event's part of `day`, in minutes; null when it does not fall on it. */
export function eventSpan(occ: Pick<Occurrence, 'start' | 'end' | 'allDay'>, day: string): Span | null {
  if (occ.allDay) return null;
  const midnight = localMidnight(day);
  const start = Math.max(0, (Date.parse(occ.start) - midnight) / 60_000);
  const end = Math.min(DAY_MINUTES, (Date.parse(occ.end) - midnight) / 60_000);
  return Number.isFinite(start) && Number.isFinite(end) && end > start ? { start, end } : null;
}

/** Each item's lane and how many lanes its overlapping run of items needs: overlapping items sit side by side. */
export function layOut<T extends Span>(items: T[]): (T & { lane: number; lanes: number })[] {
  // Too short to see is drawn as SNAP long, so it is laid out as that too.
  const seen = (s: Span) => Math.max(s.end, s.start + SNAP);
  const sorted = [...items].sort((a, b) => a.start - b.start || seen(b) - seen(a));
  const out: (T & { lane: number; lanes: number })[] = [];
  let run: (T & { lane: number; lanes: number })[] = [];
  let laneEnds: number[] = [];
  let runEnd = -1;
  const close = () => {
    out.push(...run.map((r) => ({ ...r, lanes: laneEnds.length })));
    run = [];
    laneEnds = [];
  };
  for (const item of sorted) {
    if (item.start >= runEnd) close();
    let lane = laneEnds.findIndex((end) => end <= item.start);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = seen(item);
    runEnd = Math.max(runEnd, seen(item));
    run.push({ ...item, lane, lanes: 0 });
  }
  close();
  return out;
}

/**
 * The first start from `from` (rounded up to SNAP) where `duration` minutes fit before the day ends without touching
 * `busy`; null when none is left.
 */
export function nextFreeStart(busy: Span[], duration: number, from: number): number | null {
  const up = (m: number) => Math.ceil(m / SNAP) * SNAP;
  let at = up(Math.max(0, from));
  for (const span of [...busy].sort((a, b) => a.start - b.start)) {
    if (span.end <= at) continue;
    if (span.start >= at + duration) break;
    at = up(span.end);
  }
  return at + duration <= DAY_MINUTES ? at : null;
}

/** Minutes as words: '45 min', '1 h', '1 h 30 min'. */
export function lengthText(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** A day as the Plan says it: 'Today', 'Tomorrow', 'Yesterday', else 'Mon, Dec 14'. */
export function dayWords(day: string, today: string): string {
  if (day === today) return 'Today';
  if (day === addDays(today, 1)) return 'Tomorrow';
  return day === addDays(today, -1) ? 'Yesterday' : dateLabel(day, today);
}

/** The minutes from `from` to `until` that none of `busy` covers. */
export function freeMinutes(busy: Span[], from: number, until: number): number {
  let free = 0;
  let at = from;
  for (const span of [...busy].sort((a, b) => a.start - b.start)) {
    if (at >= until) break;
    if (span.end <= at) continue;
    if (span.start >= until) break;
    if (span.start > at) free += span.start - at;
    at = Math.max(at, span.end);
  }
  return free + Math.max(0, until - at);
}
