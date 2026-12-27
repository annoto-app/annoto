import type { TaskItem } from './types';

/** Open tasks dated `day` that live outside that day's own note (`dailyObjectId`), which shows its own to-dos. */
export const dueOn = (tasks: TaskItem[], day: string, dailyObjectId: string): TaskItem[] =>
  tasks.filter((t) => t.state !== 'done' && t.date === day && t.objectId !== dailyObjectId);
