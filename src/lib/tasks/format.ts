/**
 * Shared task-display formatting utilities.
 * Kept separate so both TasksView and DailyTasks can import without creating
 * a circular dependency through the component tree.
 */
import { formatTime, formatTimeRange, isDuration, isTime } from './time';

/** Format a yyyy-mm-dd date as "Today", or "Mon DD" (e.g. "Jun 13"); with a time, "Today 9:00 AM"; with a time and
 *  a length, "Today 9:00 – 9:45 AM". */
export function formatDueLabel(iso: string, todayStr: string, time?: string | null, duration?: number | null): string {
  const day = iso === todayStr ? 'Today' : dayLabel(iso);
  if (!isTime(time)) return day;
  return `${day} ${isDuration(duration) ? formatTimeRange(time, duration) : formatTime(time)}`;
}

function dayLabel(iso: string): string {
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
