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
  /** Its length in minutes, when it has a time and a length of its own (DEFAULT_DURATION otherwise, lib/tasks/time). */
  duration?: number | null;
  /** The objects a to-do's line links to (`[[...]]`); absent for task objects. */
  links?: string[];
  kind: 'todo' | 'object';
  sourceTitle: string;
  sourceTypeId: string;
}
