import type { TaskItem } from './types';

export interface TaskBuckets {
  overdue: TaskItem[];
  today: TaskItem[];
  upcoming: TaskItem[];
  none: TaskItem[];
  done: TaskItem[];
}

/**
 * Partition tasks into date-based buckets relative to `todayIso` (yyyy-mm-dd).
 *
 * Rules (mutually exclusive, checked in order):
 *   done     — state === 'done' (any date or no date)
 *   overdue  — date < today AND state !== 'done'
 *   today    — date === today AND state !== 'done'
 *   upcoming — date > today AND state !== 'done'
 *   none     — no date AND state !== 'done'
 *
 * Input order is preserved within each bucket.
 */
export function bucketTasks(tasks: TaskItem[], todayIso: string): TaskBuckets {
  const buckets: TaskBuckets = {
    overdue: [],
    today: [],
    upcoming: [],
    none: [],
    done: [],
  };

  for (const task of tasks) {
    if (task.state === 'done') {
      buckets.done.push(task);
      continue;
    }
    if (task.date === null) {
      buckets.none.push(task);
      continue;
    }
    if (task.date < todayIso) {
      buckets.overdue.push(task);
    } else if (task.date === todayIso) {
      buckets.today.push(task);
    } else {
      buckets.upcoming.push(task);
    }
  }

  return buckets;
}
