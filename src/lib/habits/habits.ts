import type { Habit, TemplateSet } from '../../types/domain';
import { addDays } from '../date/day';
import { pickTemplate } from '../editor/template';

/**
 * Daily habits live on the Daily Note template set: the set defines them, each
 * template opts in by id. A habit is *scheduled* on a day when that day's
 * template (weekday rule, else default) tracks it — so weekday templates give
 * frequency for free, and an unscheduled day neither counts nor breaks a streak.
 * Check-ins are `${day}:${habitId}` keys (see HabitRepo).
 */

export type HabitDay = 'done' | 'missed' | 'pending' | 'off';

/** ponytail: streaks look back one year max; raise if anyone keeps one longer. */
const STREAK_LOOKBACK_DAYS = 366;

export const checkinKey = (dayIso: string, habitId: string) => `${dayIso}:${habitId}`;

export function habitsForDay(set: TemplateSet | null | undefined, dayIso: string): Habit[] {
  const ids = pickTemplate(set, dayIso)?.habitIds ?? [];
  return (set?.habits ?? []).filter((h) => ids.includes(h.id) && !(h.since && dayIso < h.since));
}

function isScheduled(set: TemplateSet, habitId: string, dayIso: string): boolean {
  const since = set.habits?.find((h) => h.id === habitId)?.since;
  if (since && dayIso < since) return false;
  return pickTemplate(set, dayIso)?.habitIds?.includes(habitId) ?? false;
}

/** Consecutive done scheduled days ending at `dayIso`; an open day that is today
 *  (or later) is still in play, so it doesn't break the streak. */
export function habitStreak(set: TemplateSet, done: Set<string>, habitId: string, dayIso: string, today: string): number {
  let streak = 0;
  for (let i = 0; i < STREAK_LOOKBACK_DAYS; i++) {
    const d = addDays(dayIso, -i);
    if (!isScheduled(set, habitId, d)) continue;
    if (done.has(checkinKey(d, habitId))) streak++;
    else if (d < today) break;
  }
  return streak;
}

/** The seven days ending on `dayIso`, oldest first. */
export function habitWeek(set: TemplateSet, done: Set<string>, habitId: string, dayIso: string, today: string): HabitDay[] {
  return [6, 5, 4, 3, 2, 1, 0].map((back) => {
    const d = addDays(dayIso, -back);
    if (!isScheduled(set, habitId, d)) return 'off';
    if (done.has(checkinKey(d, habitId))) return 'done';
    return d >= today ? 'pending' : 'missed';
  });
}
