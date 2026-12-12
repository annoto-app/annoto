import type { ReactElement } from 'react';
import { DEFAULT_DURATION } from '../../lib/tasks/time';
import { dayWords } from '../../lib/plan/grid';
import type { TaskItem } from '../../lib/tasks/types';
import { DsIcon } from '../../lib/icons/DsIcon';
import { DueBadge } from '../ui/DueBadge';
import { EmptyState } from '../ui/EmptyState';
import { IconButton } from '../ui/IconButton';
import type { PlanDragApi } from './usePlanDrag';

interface Props {
  tasks: TaskItem[];
  today: string;
  drag: PlanDragApi;
  /** Puts the to-do in the next free time of the day in view. */
  onPlan: (task: TaskItem) => void;
  onOpen: (task: TaskItem) => void;
  /** Takes the list's element: a drag over it takes a block off the day. */
  panelEl: (el: HTMLElement | null) => void;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Where the to-do lives: its note's title, or "Daily note · Today" for a daily note (titled by its date). */
const source = (task: TaskItem, today: string) => (DAY.test(task.sourceTitle) ? `Daily note · ${dayWords(task.sourceTitle, today)}` : task.sourceTitle);

/** A to-do still to plan: press it (or Enter) for the next free time, or drag it onto a day. */
function Row({ task, today, drag, onPlan, onOpen }: { task: TaskItem } & Omit<Props, 'tasks' | 'panelEl'>): ReactElement {
  const dragging = drag.drag?.task.taskId === task.taskId;
  return (
    <li className={`plan-row${dragging ? ' is-dragging' : ''}`}>
      <button
        type="button"
        className="plan-row__main"
        data-task={task.taskId}
        data-tooltip="Plan it in the next free time, or drag it onto the day"
        aria-description="Plan it in the next free time"
        onPointerDown={(e) => drag.press(e, task, 'move', null, DEFAULT_DURATION)}
        onClick={() => { if (!drag.wasDrag()) onPlan(task); }}
      >
        <span className="plan-row__t">{task.text}</span>
        <span className="plan-row__src">{source(task, today)}</span>
      </button>
      <DueBadge due={task.date} today={today} repeat={task.repeat} />
      <IconButton size="sm" label="Open its note" className="plan-row__open" onClick={() => onOpen(task)}>
        <DsIcon name="ArrowR" size={14} />
      </IconButton>
    </li>
  );
}

/** The open to-dos with no time yet. Dropping a block here takes it off the day. */
export function PlanPanel({ tasks, panelEl, ...rest }: Props): ReactElement {
  const back = rest.drag.drag?.overPanel ?? false;
  return (
    <aside className={`plan-panel${back ? ' is-drop' : ''}`} ref={panelEl} aria-label="To plan">
      <header className="plan-panel__head">
        <h2 className="plan-panel__title">To plan</h2>
        <span className="plan-panel__count">{tasks.length}</span>
      </header>
      {back ? <p className="plan-panel__drop">Drop here to take it off the day</p> : null}
      {tasks.length === 0
        ? <EmptyState icon={<DsIcon name="CheckSq" size={18} />} title="Nothing left to plan" hint="Open to-dos without a time show here." />
        : <ul className="plan-panel__list">{tasks.map((t) => <Row key={t.taskId} task={t} {...rest} />)}</ul>}
    </aside>
  );
}
