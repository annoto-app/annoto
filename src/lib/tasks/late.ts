import type { TaskItem } from './types';

const DAY_MS = 86_400_000;

/** Open, with a day that went by. */
export const isLate = (t: TaskItem, today: string): boolean => t.state !== 'done' && t.date !== null && t.date < today;

/** The latest to slip first; for to-dos that have a day. */
export const newestFirst = (a: TaskItem, b: TaskItem): number => b.date!.localeCompare(a.date!);

/** How late a day is, in words: "1 day late", "3 weeks late". */
export function lateText(date: string, today: string): string {
  const days = Math.round((Date.parse(today) - Date.parse(date)) / DAY_MS);
  const [n, unit] = days < 14 ? [days, 'day'] : days < 60 ? [Math.floor(days / 7), 'week'] : [Math.floor(days / 30), 'month'];
  return `${n} ${unit}${n === 1 ? '' : 's'} late`;
}
