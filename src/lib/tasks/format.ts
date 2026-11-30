/**
 * Shared task-display formatting utilities.
 * Kept separate so both TasksView and DailyTasks can import without creating
 * a circular dependency through the component tree.
 */

/** Format a yyyy-mm-dd date as "Today", or "Mon DD" (e.g. "Jun 13"). */
export function formatDueLabel(iso: string, todayStr: string): string {
  if (iso === todayStr) return 'Today';
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

export type DueTone = 'overdue' | 'today' | 'upcoming';

/** How a due day reads against today — one rule for every due chip in the app. */
export function dueTone(iso: string, todayStr: string): DueTone {
  if (iso < todayStr) return 'overdue';
  return iso === todayStr ? 'today' : 'upcoming';
}
