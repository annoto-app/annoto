import { ArrowUpRight } from 'lucide-react';
import { TriCheckbox } from '../ui/TriCheckbox';
import { ObjectRefChip } from '../object-chip/ObjectRefChip';
import { DueButton } from '../ui/DateButton';
import { useMoveDate } from '../tasks/useMoveDate';
import type { TaskItem } from '../../lib/tasks/types';
import { objectLabel } from '../../lib/objectLabel';

export interface TaskRowProps {
  task: TaskItem;
  /** Today as YYYY-MM-DD (injected — keeps the row pure/testable). */
  todayStr: string;
  /** @default true */
  showDueBadge?: boolean;
  onCycle: (taskId: string) => void;
  onSelect: (objectId: string) => void;
  /** Doc-todo rows only: shows the hover "Promote" action. Ignored for object rows. */
  onPromote?: (taskId: string) => void;
  /** Just ticked, and on its way out of the list (useLeavingTasks). */
  leaving?: boolean;
  /** A repeating to-do done this many times (the Weekly review counts them on one row); shown past 1. */
  times?: number;
}

/**
 * One task row, any surface. The visual rule is Annoto's global one:
 * a Task OBJECT renders as an object chip (type icon + color, opens its page);
 * a doc-TODO renders as plain text with its source chip and a hover
 * promote-to-Task action (spec 2026-07-04 §1).
 */
export function TaskRow({ task, todayStr, showDueBadge = true, onCycle, onSelect, onPromote, times = 1, leaving = false }: TaskRowProps): React.ReactElement {
  const done = task.state === 'done';
  const isObject = task.kind === 'object';
  const { move } = useMoveDate();

  return (
    <div className={leaving ? 'app-carry app-carry--leave' : 'app-carry'}>
      <TriCheckbox state={task.state} onCycle={() => onCycle(task.taskId)} ariaLabel={task.text || 'Untitled'} />

      {isObject ? (
        <span className={`app-carry__obj${done ? ' done' : ''}`}>
          <ObjectRefChip objectId={task.objectId} variant="small" onSelect={onSelect} />
        </span>
      ) : (
        <span className={`app-todo-text${done ? ' done' : ''}`}>{leaving ? <span>{task.text || 'Untitled'}</span> : task.text || 'Untitled'}</span>
      )}

      {times > 1 && <span className="app-carry__times" role="img" aria-label={`Done ${times} times`} data-tooltip={`Done ${times} times`}>×{times}</span>}

      {showDueBadge && !done && (
        <DueButton due={task.date ?? null} today={todayStr} repeat={task.repeat} time={task.time}
          id={task.taskId} about={task.text || 'Untitled'} onPick={(date) => move({ taskId: task.taskId }, date)} />
      )}

      {!isObject && (
        <button
          type="button"
          className="app-carry__src"
          data-tooltip="Open its note: this is the same to-do, not a copy" aria-description="Open its note: this is the same to-do, not a copy"
          aria-label={task.sourceTitle || 'Source object'}
          onClick={() => onSelect(task.objectId)}
        >
          {objectLabel(task.sourceTitle)}
        </button>
      )}

      {!isObject && onPromote && (
        <button
          type="button"
          className="app-carry__promote"
          data-tooltip="Make it a Task object, keeping its state and date" aria-description="Make it a Task object, keeping its state and date"
          aria-label="Promote to task"
          onClick={() => onPromote(task.taskId)}
        >
          <ArrowUpRight size={12} aria-hidden="true" /> Promote
        </button>
      )}
    </div>
  );
}
