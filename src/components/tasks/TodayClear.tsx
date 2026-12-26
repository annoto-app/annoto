import { useState, type ReactElement } from 'react';
import { Check } from '../../lib/icons/ui';

/**
 * Nothing overdue or due today: one calm line on top of the agenda. When the last one was ticked while watching, it
 * arrives with the tick drawing itself, as Inbox zero does.
 */
export function TodayClear({ left, done }: { left: number; done: number }): ReactElement | null {
  const [seen, setSeen] = useState(left);
  const [cleared, setCleared] = useState(false);
  if (left !== seen) {
    setSeen(left);
    setCleared(left === 0);
  }
  if (left > 0) return null;
  return (
    <p className={cleared ? 'tasks-clear tasks-clear--now' : 'tasks-clear'} role="status">
      <span className="tasks-clear__ic" aria-hidden="true"><Check size={14} /></span>
      {done > 0 ? 'Nothing left for today' : 'Nothing due today'}
    </p>
  );
}
