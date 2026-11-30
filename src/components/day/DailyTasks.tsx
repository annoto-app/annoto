import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useNav } from '../../stores/NavContext';
import { TaskRow } from '../task-row/TaskRow';
import { selectDailyTasks } from '../../lib/tasks/dailyRollover';
import { todayIso } from '../../lib/date/day';

// ── props ────────────────────────────────────────────────────────────────────

interface DailyTasksProps {
  /** ISO date string for the day being rendered (e.g. "2026-06-12"). */
  dayIso: string;
  /** Object ID of the daily note itself — its own todos are excluded from dueToday. */
  dailyObjectId: string;
}

// ── main component ────────────────────────────────────────────────────────────

export function DailyTasks({ dayIso, dailyObjectId }: DailyTasksProps): React.ReactElement | null {
  const tasks = useWorkspaceSelector((s) => s.tasks);
  const cycleTodo = useWorkspaceSelector((s) => s.cycleTodo);
  const { openTarget } = useNav();

  const today = todayIso();
  const { carried, dueToday } = selectDailyTasks(tasks, dayIso, dailyObjectId);

  if (carried.length === 0 && dueToday.length === 0) return null;

  const handleCycle = (taskId: string) => void cycleTodo(taskId);
  const handleSelect = (objectId: string) => openTarget({ kind: 'object', objectId });
  // DayView listens for this event and opens the TypePicker → promoteTodo.
  const handlePromote = (taskId: string) =>
    document.dispatchEvent(new CustomEvent('annoto:promote-todo', { detail: { taskId } }));

  const row = (t: (typeof carried)[number], showDueBadge: boolean) => (
    <TaskRow
      key={t.taskId}
      task={t}
      todayStr={today}
      showDueBadge={showDueBadge}
      onCycle={handleCycle}
      onSelect={handleSelect}
      onPromote={handlePromote}
    />
  );

  return (
    <div className="app-taskbox">
      {carried.length > 0 && (
        <>
          <div className="app-taskbox__h">
            Carried over <span className="app-count">{carried.length}</span>
          </div>
          {carried.map((t) => row(t, true))}
        </>
      )}

      {carried.length > 0 && dueToday.length > 0 && <div className="app-taskbox__div" />}

      {dueToday.length > 0 && (
        <>
          <div className="app-taskbox__h">Today</div>
          {dueToday.map((t) => row(t, false))}
        </>
      )}
    </div>
  );
}
