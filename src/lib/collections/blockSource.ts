import type { TaskItem } from '../tasks/types';
import type { BlockRow } from './types';

/** Project loaded todo TaskItems into queryable block rows for source.entity 'block'.
 *  `tags`/`created` are not tracked per-todo yet → [] / null (engine treats accordingly). */
export function taskItemsToRows(items: TaskItem[]): BlockRow[] {
  return items.map((t) => ({
    id: t.taskId,
    entity: 'block',
    objectId: t.objectId,
    title: t.text,
    state: t.state,
    checked: t.state === 'done',
    due: t.date,
    repeat: t.repeat ?? null,
    time: t.time ?? null,
    parent: t.sourceTitle,
    parentTypeId: t.sourceTypeId,
    tags: [],
    created: null,
  }));
}
