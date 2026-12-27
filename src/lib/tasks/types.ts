import type { TodoContext } from '../editor/doc';

export type TaskState = 'open' | 'doing' | 'done';

export const TASK_STATES: readonly TaskState[] = ['open', 'doing', 'done'];

export function nextTaskState(s: TaskState): TaskState {
  return s === 'open' ? 'doing' : s === 'doing' ? 'done' : 'open';
}

/** Tolerant read: explicit state wins; legacy boolean checked maps done/open. */
export function asTaskState(state: unknown, checked: unknown): TaskState {
  if (state === 'open' || state === 'doing' || state === 'done') return state;
  return checked === true ? 'done' : 'open';
}

export interface TaskItem {
  taskId: string;
  objectId: string;
  text: string;
  state: TaskState;
  date: string | null;
  /** A repeating to-do's rule as stored (lib/tasks/repeat); absent or null when it does not repeat. */
  repeat?: string | null;
  /** Its time of day, 'HH:MM' (lib/tasks/time); absent or null when it has none. */
  time?: string | null;
  /** For a to-do in a Daily note: what it links to and what stands over it can say what it is about (lib/tasks/topics). */
  context?: TodoContext;
  kind: 'todo' | 'object';
  sourceTitle: string;
  sourceTypeId: string;
}

/** A task's day to set ('yyyy-mm-dd'), or null to take it off. */
export interface TaskDue { taskId: string; date: string | null }

/** A to-do and the note to file it under. */
export interface TaskFiling { taskId: string; targetId: string }
