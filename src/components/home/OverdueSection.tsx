import type { ReactElement } from 'react';
import type { MeetingRow } from '../../lib/calendar/today';
import { isLate } from '../../lib/tasks/late';
import { useNav } from '../../stores/NavContext';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { LateRows } from '../day/LateRows';
import { holdLeaving, useLeavingTasks } from '../task-row/useLeavingTasks';
import { useDayLines } from '../tasks/useDayLines';
import { FoldSection } from './FoldSection';

interface Props {
  today: string;
  /** Null until the day's calendar is read (useDayLines). */
  meetings: MeetingRow[] | null;
}

/**
 * "Overdue": the same few to-dos today's note brings back, how many there are in all, and the way to the rest.
 * First on the page, and absent when nothing is late.
 */
export function OverdueSection({ today, meetings }: Props): ReactElement | null {
  const tasks = useWorkspaceSelector((s) => s.tasks);
  const cycleTodo = useWorkspaceSelector((s) => s.cycleTodo);
  const { openTarget } = useNav();
  const { leaving, tick } = useLeavingTasks((taskId) => void cycleTodo(taskId));
  const held = holdLeaving(tasks, leaving);
  const { lines, sendAway } = useDayLines({ today, tasks: held, meetings });
  const total = held.filter((t) => isLate(t, today)).length;
  if (total === 0) return null;
  return (
    <FoldSection id="overdue" title="Overdue" count={total} order={lines.map((l) => l.task.taskId).join()}
      end={total > lines.length ? <button type="button" className="home-link" onClick={() => openTarget({ kind: 'tasks' })}>See all</button> : null}>
      {lines.length > 0 ? <ul className="also-list"><LateRows today={today} lines={lines} leaving={leaving} onTick={tick} onAway={sendAway} /></ul> : null}
    </FoldSection>
  );
}
