import type { TaskItem } from './types';

/**
 * Single source of truth for the "open task" metric (#37).
 *
 * The Tasks badge (Sidebar/Home) and the Tasks list (the seeded `tasks`
 * collection_def: block source filtered by `state unchecked`) must always
 * agree. The collection's `unchecked` op resolves to `state !== 'done'`
 * (see engine.ts) over the same TaskItem set projected via `taskItemsToRows`
 * (a 1:1 mapping). Counting open tasks with the IDENTICAL predicate here
 * guarantees the badge can never diverge from the visible list.
 */
export function openTaskCount(tasks: TaskItem[]): number {
  return tasks.reduce((n, t) => (t.state !== 'done' ? n + 1 : n), 0);
}
