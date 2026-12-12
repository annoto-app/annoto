import type { AnnotoObject, ObjectType } from '../../types/domain';
import { addDays } from './day';

function isIsoDay(s: unknown): s is string {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

// 6 rows × 7 cols of ISO 'yyyy-mm-dd', Sunday-first, for the given month (1-12).
export function monthGrid(year: number, month: number): string[][] {
  const firstIso = new Date(Date.UTC(year, month - 1, 1)).toISOString().slice(0, 10);
  const dow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay(); // 0=Sun
  let cursor = addDays(firstIso, -dow);
  const weeks: string[][] = [];
  for (let w = 0; w < 6; w++) {
    const week: string[] = [];
    for (let d = 0; d < 7; d++) {
      week.push(cursor);
      cursor = addDays(cursor, 1);
    }
    weeks.push(week);
  }
  return weeks;
}

// Map ISO day → objects on that day. Daily notes by title; others by each
// date-kind PropertyDef value of their type. Deduped per (day, object).
export function objectsByDay(
  objects: AnnotoObject[],
  objectTypes: ObjectType[],
  dailyNoteTypeId: string | null,
): Map<string, AnnotoObject[]> {
  const typeById = new Map(objectTypes.map((t) => [t.id, t]));
  const byDay = new Map<string, AnnotoObject[]>();
  const seen = new Map<string, Set<string>>();

  function place(day: string, o: AnnotoObject): void {
    if (!isIsoDay(day)) return;
    let ids = seen.get(day);
    if (!ids) {
      ids = new Set();
      seen.set(day, ids);
    }
    if (ids.has(o.id)) return;
    ids.add(o.id);
    const list = byDay.get(day);
    if (list) list.push(o); // ponytail: the map is built here, pushing keeps a crowded day linear
    else byDay.set(day, [o]);
  }

  for (const o of objects) {
    if (dailyNoteTypeId && o.typeId === dailyNoteTypeId) {
      place(o.title, o);
      continue;
    }
    const type = typeById.get(o.typeId);
    if (!type) continue;
    for (const def of type.properties) {
      if (def.kind !== 'date') continue;
      const v = o.properties?.[def.id];
      if (isIsoDay(v)) place(v, o);
    }
  }
  return byDay;
}

/** The calendar's views: the month grid, a week, 3 days from the anchor, or the anchor's day. */
export type CalendarMode = 'month' | 'week' | '3day' | 'day';

const LENGTH: Record<Exclude<CalendarMode, 'month'>, number> = { day: 1, '3day': 3, week: 7 };

/** The days a column view shows: the Sunday-first week holding `anchor`, 3 days from it, or that day. */
export function viewDays(mode: Exclude<CalendarMode, 'month'>, anchor: string): string[] {
  const [y, m, d] = anchor.split('-').map(Number);
  const start = mode === 'week' ? addDays(anchor, -new Date(Date.UTC(y, m - 1, d)).getUTCDay()) : anchor;
  return Array.from({ length: LENGTH[mode] }, (_, i) => addDays(start, i));
}

/** The anchor `step` periods away: a month lands on its 1st, a week moves 7 days, 3 days moves 3, a day 1. */
export function shiftAnchor(mode: CalendarMode, anchor: string, step: number): string {
  if (mode !== 'month') return addDays(anchor, step * LENGTH[mode]);
  const [y, m] = anchor.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + step, 1)).toISOString().slice(0, 10);
}

const MONTH_TITLE = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const RANGE_TITLE = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const DAY_TITLE = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const utc = (iso: string): Date => new Date(`${iso}T00:00:00Z`);

/** 'December 2026' for a month; 'Nov 29 – Dec 5, 2026' for the days a column view shows; 'Thursday, Dec 10, 2026'
 *  for a day. */
export function periodTitle(mode: CalendarMode, anchor: string): string {
  if (mode === 'month') return MONTH_TITLE.format(utc(anchor));
  if (mode === 'day') return DAY_TITLE.format(utc(anchor));
  const days = viewDays(mode, anchor);
  return RANGE_TITLE.formatRange(utc(days[0]), utc(days[days.length - 1]));
}

/** The date properties that put `o` on `day`: what a drag off that day rewrites. */
export function datePropsOn(o: AnnotoObject, type: ObjectType, day: string): string[] {
  return type.properties.filter((def) => def.kind === 'date' && o.properties?.[def.id] === day).map((def) => def.id);
}
