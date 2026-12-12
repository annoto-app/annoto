import type { CSSProperties, ReactElement } from 'react';
import { DEFAULT_DURATION } from '../../lib/tasks/time';
import type { TaskItem } from '../../lib/tasks/types';
import { DsIcon } from '../../lib/icons/DsIcon';
import { dayWords, lengthText } from '../../lib/plan/grid';
import { DUE_FILTERS, GROUP_BYS, type DueFilter, type Group, type GroupBy } from '../../lib/plan/groups';
import { DueBadge } from '../ui/DueBadge';
import { EmptyState } from '../ui/EmptyState';
import { IconButton } from '../ui/IconButton';
import { Input } from '../ui/Input';
import { Select } from '../ui/Select';
import type { PlanDragApi } from './usePlanDrag';

/** How the list is grouped and filtered, and which groups are folded. */
export interface PanelView {
  groupBy: GroupBy;
  show: DueFilter;
  query: string;
  /** Keys of the folded groups. */
  folded: ReadonlySet<string>;
}

interface Props {
  groups: Group[];
  /** To-dos still to plan before the filters: says whether the list is empty or only filtered empty. */
  total: number;
  today: string;
  /** Minutes planned on the days in view, and free between 9:00 and 18:00 (from now on today). */
  summary: { planned: number; free: number; days: string[] };
  view: PanelView;
  onView: (patch: Partial<PanelView>) => void;
  onFold: (key: string) => void;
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
const dot = (g: Group): CSSProperties => ({ '--_s': `var(--type-${g.color ?? 'slate'}-solid)` } as CSSProperties);

type RowProps = Pick<Props, 'today' | 'drag' | 'onPlan' | 'onOpen'> & { task: TaskItem };

/** A to-do still to plan: press it (or Enter) for the next free time, or drag it onto a day. */
function Row({ task, today, drag, onPlan, onOpen }: RowProps): ReactElement {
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

/** A group: its name and colour, how many to plan and the time already planned; folds to its header. */
function GroupView({ group, folded, onFold, flat, ...row }: Omit<RowProps, 'task'> & { group: Group; folded: boolean; onFold: () => void; flat: boolean }): ReactElement {
  const rows = <ul className="plan-panel__list">{group.tasks.map((t) => <Row key={t.taskId} task={t} {...row} />)}</ul>;
  if (flat) return rows;
  const id = `plan-group-${group.key}`;
  return (
    <section className="plan-group" aria-labelledby={id}>
      <h3 className="plan-group__h">
        <button type="button" id={id} className="plan-group__head" aria-expanded={!folded} onClick={onFold}>
          <DsIcon name={folded ? 'ChevRight' : 'ChevDown'} size={14} />
          <span className="plan-group__dot" style={dot(group)} aria-hidden="true" />
          <span className="plan-group__name">{group.name}</span>
          <span className="plan-group__count">{group.tasks.length}</span>
          {group.planned > 0 && <span className="plan-group__time">{lengthText(group.planned)} planned</span>}
        </button>
      </h3>
      {!folded && group.tasks.length > 0 && rows}
    </section>
  );
}

/** The open to-dos with no time yet, in groups. Dropping a block here takes it off the day. */
export function PlanPanel({ groups, total, summary, view, onView, onFold, panelEl, ...row }: Props): ReactElement {
  const back = row.drag.drag?.overPanel ?? false;
  const shown = new Set(groups.flatMap((g) => g.tasks.map((t) => t.taskId))).size;
  const span = summary.days.length === 1 ? dayWords(summary.days[0], row.today) : `These ${summary.days.length} days`;
  const why = 'Free between 9:00 and 18:00, around your meetings and blocks';
  return (
    <aside className={`plan-panel${back ? ' is-drop' : ''}`} ref={panelEl} aria-label="To plan">
      <header className="plan-panel__head">
        <div className="plan-panel__line">
          <h2 className="plan-panel__title">To plan</h2>
          <span className="plan-panel__count">{shown}</span>
        </div>
        <p className="plan-panel__sum" data-tooltip={why} aria-description={why}>
          <span className="plan-panel__sum-k">{span}:</span> {lengthText(summary.planned)} planned · {lengthText(summary.free)} free
        </p>
        <div className="plan-panel__controls">
          <Select size="sm" aria-label="Group by" value={view.groupBy} onChange={(e) => onView({ groupBy: e.target.value as GroupBy })}>
            {GROUP_BYS.map((g) => <option key={g.id} value={g.id}>{g.id === 'none' ? 'No groups' : `By ${g.label.toLowerCase()}`}</option>)}
          </Select>
          <Select size="sm" aria-label="Show" value={view.show} onChange={(e) => onView({ show: e.target.value as DueFilter })}>
            {DUE_FILTERS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
          </Select>
        </div>
        <Input
          size="sm"
          type="search"
          placeholder="Filter to-dos…"
          aria-label="Filter to-dos"
          leadingIcon={<DsIcon name="Search" size={14} />}
          value={view.query}
          onChange={(e) => onView({ query: e.target.value })}
        />
      </header>
      {back ? <p className="plan-panel__drop">Drop here to take it off the day</p> : null}
      <div className="plan-panel__body">
        {total === 0
          ? <EmptyState icon={<DsIcon name="CheckSq" size={18} />} title="Nothing left to plan" hint="Open to-dos without a time show here." />
          : shown === 0
            ? <EmptyState icon={<DsIcon name="Filter" size={18} />} title="No to-dos match" hint="Change the filter, or show any date." />
            : groups.map((g) => (
              <GroupView key={g.key} group={g} folded={view.folded.has(g.key)} onFold={() => onFold(g.key)} flat={view.groupBy === 'none'} {...row} />
            ))}
      </div>
    </aside>
  );
}
