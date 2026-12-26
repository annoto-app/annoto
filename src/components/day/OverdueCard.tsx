import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useNav } from '../../stores/NavContext';
import { TaskRow } from '../task-row/TaskRow';
import { useLeavingTasks } from '../task-row/useLeavingTasks';
import { selectDailyTasks } from '../../lib/tasks/dailyRollover';
import { todayIso } from '../../lib/date/day';
import { objectLabel } from '../../lib/objectLabel';

interface Props {
  /** ISO date string for the day being rendered (e.g. "2026-06-12"). */
  dayIso: string;
  /** Object ID of the daily note itself — its own todos are excluded. */
  dailyObjectId: string;
  /** The day's own tasks instead: todos dated this day, written in other notes. */
  due?: boolean;
}

/**
 * Overdue tasks, pulled out of the old flat DailyTasks box into a standalone
 * flat "needs attention" section in the day rail.
 *
 * Uses selectDailyTasks(...).carried — i.e. date < dayIso && state !== 'done'.
 * With `due`, the same card lists selectDailyTasks(...).dueToday instead — a
 * `!tomorrow` written in today's note shows up on tomorrow — and, after the
 * to-dos, the plain lines dated this day, each opening the note it was written in.
 *
 * Renders nothing when the list is empty — the card should never sit
 * empty in the rail.
 */
export function OverdueCard({ dayIso, dailyObjectId, due = false }: Props): React.ReactElement | null {
  const tasks = useWorkspaceSelector((s) => s.tasks);
  const datedLines = useWorkspaceSelector((s) => s.datedLines);
  const cycleTodo = useWorkspaceSelector((s) => s.cycleTodo);
  const { openTarget } = useNav();

  const { leaving, tick } = useLeavingTasks((taskId) => void cycleTodo(taskId));
  // A to-do just ticked is still picked as if open, until it has animated out.
  const held = leaving.size === 0 ? tasks : tasks.map((t) => (leaving.has(t.taskId) && t.state === 'done' ? { ...t, state: 'open' as const } : t));
  const { carried, dueToday } = selectDailyTasks(held, dayIso, dailyObjectId);
  const isDone = (taskId: string) => leaving.has(taskId) && tasks.some((t) => t.taskId === taskId && t.state === 'done');
  // Dated objects already sit in the day's agenda; Due lists the todos.
  const list = due ? dueToday.filter((t) => t.kind === 'todo') : carried;
  // Plain lines dated this day (not to-dos) — the day's own note already shows its own.
  const lines = due ? datedLines.filter((l) => l.date === dayIso && l.objectId !== dailyObjectId) : [];
  if (list.length + lines.length === 0) return null;
  const label = due ? 'Due' : 'Overdue';

  const today = todayIso();
  const handleSelect = (objectId: string) => openTarget({ kind: 'object', objectId });
  const handlePromote = (taskId: string) =>
    document.dispatchEvent(new CustomEvent('annoto:promote-todo', { detail: { taskId } }));

  return (
    <section className={`day-railsec day-railsec--${due ? 'due' : 'ovd'}`} aria-label={label}>
      <div className="day-railsec__h">
        <span className="day-railsec__dot" aria-hidden="true" />
        <span className="day-railsec__lbl">{label}</span>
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
