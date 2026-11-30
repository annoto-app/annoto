import type { AnnotoObject } from '../../types/domain';
import type { FeedItem } from '../feed/types';
import { bucketTasks } from '../tasks/buckets';
import type { TaskItem } from '../tasks/types';

export type TodayTask =
  | { kind: 'annoto'; task: TaskItem; overdue: boolean; projectTitle: string | null }
  | { kind: 'clickup'; item: FeedItem; overdue: boolean };

/**
 * Today's tasks (LifeOS spec §4.2): Annoto tasks overdue or due today, and every open
 * ClickUp task the AI sent (it already applied the activity heuristic). Overdue first,
 * then by due date, undated last.
 */
export function todayTasks(tasks: TaskItem[], feed: FeedItem[], objects: AnnotoObject[], projectTypeId: string | null, today: string): TodayTask[] {
  const byId = new Map(objects.map((o) => [o.id, o]));
  const projectTitle = (objectId: string) => {
    const o = byId.get(objectId);
    return o && projectTypeId && o.typeId === projectTypeId ? o.title : null;
  };
  const { overdue, today: dueToday } = bucketTasks(tasks, today);
  const rows: { row: TodayTask; due: string | null }[] = [
    ...[...overdue, ...dueToday].map((task) => ({
      row: { kind: 'annoto' as const, task, overdue: task.date !== null && task.date < today, projectTitle: projectTitle(task.objectId) },
      due: task.date,
    })),
    ...feed
      .filter((i) => i.status === 'open' && i.data.kind === 'task')
      .map((item) => ({ row: { kind: 'clickup' as const, item, overdue: item.due !== null && item.due < today }, due: item.due })),
  ];
  return rows
    .sort((a, b) => Number(b.row.overdue) - Number(a.row.overdue) || (a.due ?? '9999').localeCompare(b.due ?? '9999'))
    .map((r) => r.row);
}
