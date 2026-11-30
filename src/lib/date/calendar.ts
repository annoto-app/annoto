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
    byDay.set(day, [...(byDay.get(day) ?? []), o]);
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
