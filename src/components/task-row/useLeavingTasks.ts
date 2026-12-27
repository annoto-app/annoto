import { useState } from 'react';
import type { TaskItem } from '../../lib/tasks/types';

/** How long a to-do just ticked stays where it was: the line draws through it, then it goes (app.css, task-leave). */
export const LEAVE_MS = 900;

/** The to-dos as they were for picking a list: one just ticked still counts as open, until it has animated out. */
export const holdLeaving = (tasks: TaskItem[], leaving: ReadonlySet<string>): TaskItem[] =>
  (leaving.size === 0 ? tasks : tasks.map((t) => (leaving.has(t.taskId) && t.state === 'done' ? { ...t, state: 'open' as const } : t)));

/**
 * Keeps a to-do in its place for a moment after it is done, instead of taking it from under the pointer: time to
 * see the tick, and to click again if it was the wrong one. `tick` runs `cycle` and holds the row.
 */
export function useLeavingTasks(cycle: (taskId: string) => void): {
  leaving: ReadonlySet<string>;
  tick: (taskId: string) => void;
  /** Holds rows someone else is about to finish (many at once). */
  hold: (taskIds: string[]) => void;
} {
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(() => new Set());
  const hold = (taskIds: string[]) => {
    setLeaving((held) => new Set([...held, ...taskIds]));
    setTimeout(() => setLeaving((held) => new Set([...held].filter((id) => !taskIds.includes(id)))), LEAVE_MS);
  };
  const tick = (taskId: string) => {
    hold([taskId]);
    cycle(taskId);
  };
  return { leaving, tick, hold };
}
