import { useState, type ReactElement } from 'react';
import { AlarmClock, CircleDot, SquareCheckBig } from 'lucide-react';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { addDays } from '../../lib/date/day';
import { objectLabel } from '../../lib/objectLabel';
import { sourceLabel } from '../../lib/feed/syncLabel';
import type { DoneToday } from '../../lib/home/dayEnd';
import { keepOrder, type TodayTask } from '../../lib/home/todayTasks';
import { dueMoment, formatTime } from '../../lib/tasks/time';
import type { TaskItem } from '../../lib/tasks/types';
import type { FeedItem } from '../../lib/feed/types';
import { Button } from '../ui/Button';
import { Collapse } from '../ui/Collapse';
import { DueBadge } from '../ui/DueBadge';
import { EmptyState } from '../ui/EmptyState';
import { IconButton } from '../ui/IconButton';
import { TriCheckbox } from '../ui/TriCheckbox';
import { AddTodo } from './AddTodo';
import { DoneList } from './DoneList';
import { ItemActions } from './PersonRow';
import { replyFor, type Openers } from './reply';
import { DayItems, RowMenu } from './RowMenu';
import type { TodoActions } from './useTodoActions';

const CAP = 6;

/** A late row's day, or the time of one for today: red and amber once they are past, nothing for the rest. */
function Due({ due, time, today, now }: { due: string | null; time?: string | null; today: string; now: Date }): ReactElement | null {
  if (due !== null && due !== today) return <span className="home-todo__due"><span className="home-sr">due </span><DueBadge due={due} today={today} time={time} /></span>;
  if (!time) return null;
  return <span className={dueMoment(today, time) < now ? 'home-wait home-wait--long' : 'home-wait'}><span className="home-sr">at </span>{formatTime(time)}</span>;
}

function Todo({ task, today, now, actions }: { task: TaskItem; today: string; now: Date; actions: TodoActions }): ReactElement {
  const dailyTypeId = useWorkspaceSelector((s) => s.dailyNoteTypeId);
  // Where it is written, unless that says nothing: today's own note, or the task's own page.
  const inTodaysNote = task.sourceTypeId === dailyTypeId && task.sourceTitle === today;
  const source = task.kind === 'object' || inTodaysNote ? null : objectLabel(task.sourceTitle);
  const text = task.text || 'Untitled';
  return (
    <li className="home-todo">
      <TriCheckbox state={task.state} ariaLabel={text} onCycle={() => void actions.cycle(task)} />
      <button type="button" className="home-todo__main" data-home-row="" data-task={task.taskId} aria-label={source ? `${text}, in ${source}` : text} onClick={() => actions.open(task)}>
        <span className="home-todo__text">{text}</span>
        {source ? <span className="home-todo__src">{source}</span> : null}
      </button>
      <Due due={task.date} time={task.time} today={today} now={now} />
      <div className="home-actions">
        <IconButton size="sm" label="Move to tomorrow" shortcut="S" onClick={() => void actions.moveTo(task, addDays(today, 1))}><AlarmClock /></IconButton>
        <RowMenu label={`Plan: ${text}`}>
          {task.date !== today ? (
            <button type="button" className="home-menu__item" onClick={() => void actions.moveTo(task, today)}>Today<span className="home-menu__hint">T</span></button>
          ) : null}
          <DayItems today={today} initial={addDays(today, 1)} confirm="Move" onPick={(date) => void actions.moveTo(task, date)} />
          <hr className="home-menu__sep" />
          <button type="button" className="home-menu__item" onClick={() => actions.open(task)}>Open the note<span className="home-menu__hint">R</span></button>
          <button type="button" className="home-menu__item" onClick={() => void actions.done(task)}>Done<span className="home-menu__hint">E</span></button>
        </RowMenu>
      </div>
    </li>
  );
}

/** A task the AI sent from a tracker: it is ticked there, so a glyph stands where the box would be. */
function TrackerTask({ item, today, now, open }: { item: FeedItem; today: string; now: Date; open: Openers }): ReactElement {
  const data = item.data.kind === 'task' ? item.data : null;
  const source = data?.projectName ?? sourceLabel(item.source);
  return (
    <li className="home-todo">
      <CircleDot size={16} className="home-todo__glyph" aria-hidden="true" />
      <button type="button" className="home-todo__main" data-home-row="" data-ask={item.id} aria-label={`${data?.key ? `${data.key} ` : ''}${item.title}, in ${source}`} onClick={() => replyFor(item, open)?.()}>
        {data?.key ? <span className="home-key">{data.key}</span> : null}
        <span className="home-todo__text">{item.title}</span>
        <span className="home-todo__src">{source}</span>
      </button>
      <Due due={item.due} today={today} now={now} />
      <ItemActions item={item} today={today} open={open} />
    </li>
  );
}

interface Props {
  rows: TodayTask[];
  today: string;
  now: Date;
  actions: TodoActions;
  open: Openers;
  done: DoneToday;
  /** The day is winding down: offer to move what is left, and say what tomorrow holds. */
  evening: boolean;
  /** Tomorrow in a few words; null when nothing is on it. */
  tomorrow: string | null;
  onOpenTomorrow(): void;
}

/**
 * Today: the to-dos that need the person today, one line each, a few at a time (lib/home/todayTasks has the order).
 * Events and habits stay in the Daily note: a list of one kind of thing is what makes this one readable.
 */
export function TodaySection({ rows, today, now, actions, open, done, evening, tomorrow, onOpenTomorrow }: Props): ReactElement {
  const [all, setAll] = useState(false);
  const [doneOpen, setDoneOpen] = useState(false);
  const [added, setAdded] = useState<readonly string[]>([]);
  const ids = rows.map((r) => r.id);
  const [order, setOrder] = useState<readonly string[]>(ids);
  // Rows keep their place while the list is on screen; the next visit sorts them again.
  const kept = keepOrder(order, ids);
  if (kept !== order) setOrder(kept);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const ordered = kept.flatMap((id) => byId.get(id) ?? []);
  const shown = all ? ordered : ordered.filter((r, i) => i < CAP || added.includes(r.id));
  const hidden = ordered.length - shown.length;
  // Late ones keep their day: moving them would hide how long they have waited.
  const rest = rows.flatMap((r) => (r.kind === 'annoto' && !r.overdue ? [r.task] : []));
  const doneCount = done.todos.length + done.items.length;
  const hiddenLate = ordered.filter((r) => r.overdue && !shown.includes(r)).length;

  return (
    <section className="home-sec" aria-labelledby="home-today">
      <div className="home-sec__h">
        <h2 id="home-today" className="home-sec__title" tabIndex={-1}>
          Today{rows.length > 0 ? <span className="home-sec__count">{rows.length}</span> : null}
        </h2>
        <div className="home-sec__end">
          {doneCount > 0 ? (
            <button type="button" className="home-link" aria-expanded={doneOpen} onClick={() => setDoneOpen((o) => !o)}>{doneCount} done</button>
          ) : null}
          {evening && rest.length > 0 ? (
            <Button variant="secondary" size="sm" onClick={() => void actions.moveAll(rest, addDays(today, 1))}>Move {rest.length} to tomorrow</Button>
          ) : null}
        </div>
      </div>
      {rows.length === 0 ? <EmptyState icon={<SquareCheckBig />} title={doneCount > 0 ? 'All done for today' : 'No to-dos for today'} /> : (
        <ul className="home-list">
          {shown.map((row) => (row.kind === 'annoto'
            ? <Todo key={row.id} task={row.task} today={today} now={now} actions={actions} />
            : <TrackerTask key={row.id} item={row.item} today={today} now={now} open={open} />))}
        </ul>
      )}
      {hidden > 0 ? (
        <button type="button" className="home-more" onClick={() => setAll(true)}>{hiddenLate === hidden ? `+${hidden} overdue` : `+${hidden} more${hiddenLate ? `, ${hiddenLate} overdue` : ''}`}</button>
      ) : null}
      <AddTodo today={today} onAdded={(id) => setAdded((ids) => [...ids, id])} />
      {doneCount > 0 ? <Collapse open={doneOpen}><DoneList done={done} actions={actions} /></Collapse> : null}
      {evening && tomorrow ? (
        <button type="button" className="home-then" data-tooltip="Open tomorrow's note" aria-description="Open tomorrow's note" onClick={onOpenTomorrow}>Tomorrow: {tomorrow}</button>
      ) : null}
    </section>
  );
}
