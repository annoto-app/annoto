import { useState } from 'react';

/** How long a to-do just ticked stays where it was: the line draws through it, then it goes (app.css, task-leave). */
export const LEAVE_MS = 900;

/**
 * Keeps a to-do in its place for a moment after it is done, instead of taking it from under the pointer: time to
 * see the tick, and to click again if it was the wrong one. `tick` runs `cycle` and holds the row.
 */
export function useLeavingTasks(cycle: (taskId: string) => void): { leaving: ReadonlySet<string>; tick: (taskId: string) => void } {
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(() => new Set());
  const tick = (taskId: string) => {
    setLeaving((held) => new Set(held).add(taskId));
    setTimeout(() => setLeaving((held) => new Set([...held].filter((id) => id !== taskId))), LEAVE_MS);
    cycle(taskId);
  };
  return { leaving, tick };
}
