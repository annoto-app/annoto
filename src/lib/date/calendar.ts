import type { AnnotoObject, ObjectType } from '../../types/domain';
import { addDays, firstOfWeek, type FirstWeekday } from './day';

const WEEK = 7;

function isIsoDay(s: unknown): s is string {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

/** The weeks the month (1-12) touches, each 7 ISO days from the day weeks start on: 4 to 6 of them. */
export function monthGrid(year: number, month: number, first: FirstWeekday): string[][] {
  const iso = (day: Date) => day.toISOString().slice(0, 10);
  const last = iso(new Date(Date.UTC(year, month, 0)));
  const weeks: string[][] = [];
  for (let start = firstOfWeek(iso(new Date(Date.UTC(year, month - 1, 1))), first); start <= last; start = addDays(start, WEEK)) {
    weeks.push(Array.from({ length: WEEK }, (_, i) => addDays(start, i)));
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

/** The calendar's views: the month grid, a week, or 3 days from the anchor. */
export type CalendarMode = 'month' | 'week' | '3day';

const THREE_DAYS = 3;

/** The days a column view shows: the week holding `anchor`, or 3 days from it. */
export function viewDays(mode: 'week' | '3day', anchor: string, first: FirstWeekday): string[] {
  const start = mode === 'week' ? firstOfWeek(anchor, first) : anchor;
  return Array.from({ length: mode === 'week' ? WEEK : THREE_DAYS }, (_, i) => addDays(start, i));
}

/** The anchor `step` periods away: a month lands on its 1st, a week moves 7 days, 3 days moves 3. */
export function shiftAnchor(mode: CalendarMode, anchor: string, step: number): string {
  if (mode !== 'month') return addDays(anchor, step * (mode === 'week' ? WEEK : THREE_DAYS));
  const [y, m] = anchor.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + step, 1)).toISOString().slice(0, 10);
}

const MONTH_TITLE = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const RANGE_TITLE = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const utc = (iso: string): Date => new Date(`${iso}T00:00:00Z`);

/** 'December 2026' for a month; 'Nov 29 – Dec 5, 2026' for the days a column view shows. */
export function periodTitle(mode: CalendarMode, anchor: string, first: FirstWeekday): string {
  if (mode === 'month') return MONTH_TITLE.format(utc(anchor));
  const days = viewDays(mode, anchor, first);
  return RANGE_TITLE.formatRange(utc(days[0]), utc(days[days.length - 1]));
}

/** The date properties that put `o` on `day`: what a drag off that day rewrites. */
export function datePropsOn(o: AnnotoObject, type: ObjectType, day: string): string[] {
  return type.properties.filter((def) => def.kind === 'date' && o.properties?.[def.id] === day).map((def) => def.id);
}
