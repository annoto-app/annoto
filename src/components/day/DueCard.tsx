import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useNav } from '../../stores/NavContext';
import { TaskRow } from '../task-row/TaskRow';
import { holdLeaving, useLeavingTasks } from '../task-row/useLeavingTasks';
import { dueOn } from '../../lib/tasks/dueOn';
import { todayIso } from '../../lib/date/day';
import { objectLabel } from '../../lib/objectLabel';

interface Props {
  /** ISO date string for the day being rendered (e.g. "2026-06-12"). */
  dayIso: string;
  /** Object ID of the daily note itself — its own todos are excluded. */
  dailyObjectId: string;
}

/**
 * What other notes have for a day, beside its note: the to-dos dated that day (a `!tomorrow` written in today's note
 * shows up on tomorrow), then the plain lines, each opening the note it was written in. Today's own note has them at its
 * top instead (AlsoToday). Renders nothing when there are none.
 */
export function DueCard({ dayIso, dailyObjectId }: Props): React.ReactElement | null {
  const tasks = useWorkspaceSelector((s) => s.tasks);
  const datedLines = useWorkspaceSelector((s) => s.datedLines);
  const cycleTodo = useWorkspaceSelector((s) => s.cycleTodo);
  const { openTarget } = useNav();

  const { leaving, tick } = useLeavingTasks((taskId) => void cycleTodo(taskId));
  const isDone = (taskId: string) => leaving.has(taskId) && tasks.some((t) => t.taskId === taskId && t.state === 'done');
  // Dated objects already sit in the day's agenda; this lists the to-dos.
  const list = dueOn(holdLeaving(tasks, leaving), dayIso, dailyObjectId).filter((t) => t.kind === 'todo');
  // Plain lines dated this day (not to-dos) — the day's own note already shows its own.
  const lines = datedLines.filter((l) => l.date === dayIso && l.objectId !== dailyObjectId);
  if (list.length + lines.length === 0) return null;

  const today = todayIso();
  const handleSelect = (objectId: string) => openTarget({ kind: 'object', objectId });
  const handlePromote = (taskId: string) =>
    document.dispatchEvent(new CustomEvent('annoto:promote-todo', { detail: { taskId } }));

  return (
    <section className="day-railsec day-railsec--due" aria-label="Due">
      <div className="day-railsec__h">
        <span className="day-railsec__dot" aria-hidden="true" />
        <span className="day-railsec__lbl">Due</span>
        <span className="day-railsec__n">{list.filter((t) => !isDone(t.taskId)).length + lines.length}</span>
      </div>
      {list.map((t) => (
        <TaskRow
          key={t.taskId}
          task={isDone(t.taskId) ? { ...t, state: 'done' } : t}
          leaving={isDone(t.taskId)}
          todayStr={today}
          onCycle={tick}
          onSelect={handleSelect}
          onPromote={handlePromote}
        />
      ))}
      {lines.map((l, i) => (
        <div key={`${l.objectId}:${i}`} className="app-carry">
          <span className="app-carry__dot" aria-hidden="true" />
          <span className="app-todo-text">{l.text || 'Untitled'}</span>
          <button className="app-carry__src" aria-label={l.sourceTitle} onClick={() => handleSelect(l.objectId)}>
            {objectLabel(l.sourceTitle)}
          </button>
        </div>
      ))}
    </section>
  );
}
