import type { FeedItem } from '../feed/types';
import { isSnoozed } from '../feed/snooze';
import type { TaskItem } from '../tasks/types';

export type TodayTask =
  | { kind: 'annoto'; id: string; task: TaskItem; overdue: boolean }
  | { kind: 'tracker'; id: string; item: FeedItem; overdue: boolean };

/** Where a row sits: in progress, then at a time today, then the rest of today, then late. */
function group(row: TodayTask): number {
  if (row.kind === 'annoto' && row.task.state === 'doing') return 0;
  if (row.overdue) return 3;
  return row.kind === 'annoto' && row.task.time ? 1 : 2;
}

const dueOf = (row: TodayTask): string => (row.kind === 'annoto' ? row.task.date : row.item.due) ?? '';
const timeOf = (row: TodayTask): string => (row.kind === 'annoto' ? row.task.time : null) ?? '';

/**
 * Today on the Home: the to-dos in progress, due today or late, and every open task the AI sent from a tracker (it
 * already kept those that matter now) unless snoozed. Late ones come last, the latest to slip first: an old backlog
 * must not push today off the list.
 */
export function todayTasks(tasks: TaskItem[], feed: FeedItem[], today: string, now: Date): TodayTask[] {
  const rows: TodayTask[] = [
    ...tasks
      .filter((t) => t.state !== 'done' && t.date !== null && t.date <= today)
      .map((task) => ({ kind: 'annoto' as const, id: task.taskId, task, overdue: task.date! < today })),
    ...feed
      .filter((i) => i.status === 'open' && i.data.kind === 'task' && !isSnoozed(i, now))
      .map((item) => ({ kind: 'tracker' as const, id: item.id, item, overdue: item.due !== null && item.due < today })),
  ];
  return rows.sort((a, b) => {
    const [x, y] = [group(a), group(b)];
    if (x !== y) return x - y;
    return x === 1 ? timeOf(a).localeCompare(timeOf(b)) : x === 3 ? dueOf(b).localeCompare(dueOf(a)) : 0;
  });
}

/**
 * The rows' order while the list is on screen: a row keeps its place when its state or day changes, so ticking one
 * never moves another under the pointer, and one that left has its place waiting for Undo. A new row goes after the one
 * it follows in `ids`.
 */
export function keepOrder(shown: readonly string[], ids: readonly string[]): readonly string[] {
  const known = new Set(shown);
  return ids.reduce<readonly string[]>((order, id, i) => {
    if (known.has(id)) return order;
    const at = i === 0 ? 0 : order.indexOf(ids[i - 1]) + 1;
    return [...order.slice(0, at), id, ...order.slice(at)];
  }, shown);
}
