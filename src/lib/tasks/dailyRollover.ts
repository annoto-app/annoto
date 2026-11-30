import type { TaskItem } from './types';

export interface DailyTasksSelection {
  /** Overdue tasks (date < dayIso, not done) from any source object. */
  carried: TaskItem[];
  /** Tasks due today (date === dayIso, not done) living OUTSIDE the given daily object. */
  dueToday: TaskItem[];
}

/**
 * Derive which tasks surface in a daily note's Tasks box.
 *
 * carried  = date < dayIso && state !== 'done' && objectId !== dailyObjectId
 * dueToday = date === dayIso && state !== 'done' && objectId !== dailyObjectId
 *
 * Both groups exclude the daily's OWN todos: they are already visible in the
 * editor body right above the box — listing them again would duplicate them
 * (a todo written here with a past !date stays editor-only).
 * Input order is preserved within each group.
 */
export function selectDailyTasks(
  tasks: TaskItem[],
  dayIso: string,
  dailyObjectId: string,
): DailyTasksSelection {
  const carried: TaskItem[] = [];
  const dueToday: TaskItem[] = [];

  for (const t of tasks) {
    if (t.state === 'done') continue;
    if (!t.date) continue;
    if (t.objectId === dailyObjectId) continue;

    if (t.date < dayIso) {
      carried.push(t);
    } else if (t.date === dayIso) {
      dueToday.push(t);
    }
  }

  return { carried, dueToday };
}
