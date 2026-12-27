import type { TaskItem } from './types';

export interface TodoProgress { done: number; total: number }

/** One count per list of tasks: every sidebar row asks for its own. */
const counted = new WeakMap<TaskItem[], Map<string, TodoProgress>>();

function countAll(tasks: TaskItem[]): Map<string, TodoProgress> {
  const byNote = new Map<string, TodoProgress>();
  for (const { kind, objectId, state } of tasks) {
    if (kind !== 'todo') continue;
    const { done, total } = byNote.get(objectId) ?? { done: 0, total: 0 };
    byNote.set(objectId, { done: done + Number(state === 'done'), total: total + 1 });
  }
  return byNote;
}

/** How many of the to-dos written in a note are done; null when it has none. */
export function todoProgress(tasks: TaskItem[], objectId: string): TodoProgress | null {
  const byNote = counted.get(tasks) ?? countAll(tasks);
  counted.set(tasks, byNote);
  return byNote.get(objectId) ?? null;
}

export const progressLabel = ({ done, total }: TodoProgress): string => `${done} of ${total} ${total === 1 ? 'to-do' : 'to-dos'} done`;
