import type { CSSProperties, DOMAttributes, ReactElement } from 'react';
import { TriCheckbox } from '../ui/TriCheckbox';
import { monthLines, type CalendarItem, type EventItem } from '../../lib/calendar/dayContents';
import type { Occurrence } from '../../lib/calendar/types';
import { shortDate } from '../../lib/date/day';
import { objectLabel } from '../../lib/objectLabel';
import type { TaskItem } from '../../lib/tasks/types';
import { asTypeColor } from '../../lib/typeColor';
import type { AnnotoObject, ObjectType } from '../../types/domain';

/** What the items of a day open and change. */
export interface ItemActions {
  openObject(id: string): void;
  openDay(date: string): void;
  /** The meeting's note, made when it has none; `day` is the one it starts on. */
  openMeeting(occ: Occurrence, day: string): void;
  tick(task: TaskItem): void;
  openTask(task: TaskItem): void;
}

interface Props {
  day: string;
  items: readonly CalendarItem[];
  typeById: Map<string, ObjectType>;
  actions: ItemActions;
  /** A dated object's part in a drag to another day (CalendarDays, useDayDrag). */
  drag: {
    itemDrag(o: AnnotoObject, day: string): DOMAttributes<HTMLElement> & { draggable?: boolean };
    isDragging(o: AnnotoObject, day: string): boolean;
  };
}

const hue = (color: string | null | undefined): CSSProperties | undefined => {
  const c = asTypeColor(color ?? undefined);
  return c ? ({ '--_s': `var(--type-${c}-solid)`, '--_b': `var(--type-${c}-soft)` } as CSSProperties) : undefined;
};

/** The space is for screen readers, which else run the time into the title. */
const Time = ({ at }: { at: string }): ReactElement => <><span className="app-event__time">{at}</span>{' '}</>;

const Dot = (): ReactElement => <span className="app-event__dot" aria-hidden="true" />;

/** Something on a calendar. A meeting opens its note, an event its day; an all-day one is only there to be read. */
function OnCalendar({ item, actions }: { item: EventItem; actions: ItemActions }): ReactElement {
  if (!item.range) return <div className="app-event" style={hue(item.color)}><Dot /><span className="app-event__lb">{item.occ.title}</span></div>;
  const opens = item.kind === 'event' ? 'Open the day' : item.hasNote ? 'Open its note' : 'Make its note';
  const hint = `${item.range} · ${opens}`;
  return (
    <button
      type="button" className="app-event" style={hue(item.color)} data-tooltip={hint} aria-description={hint}
      onClick={() => (item.kind === 'event' ? actions.openDay(item.day) : actions.openMeeting(item.occ, item.day))}
    >
      <Dot />
      <span className="app-event__lb">{item.time ? <Time at={item.time} /> : null}{item.occ.title}</span>
    </button>
  );
}

/** What makes a dated object open, drag and take the focus back after a move (CalendarDays, useDayDrag). */
const handle = ({ day, actions, drag }: Props, object: AnnotoObject) =>
  ({ 'data-item': `${object.id}@${day}`, onClick: () => actions.openObject(object.id), ...drag.itemDrag(object, day) });

/** A chip in its type's color, led by a dot. A to-do written in a note is not one: it has no type. */
function Chip({ item, ...props }: Props & { item: CalendarItem }): ReactElement | null {
  if ('occ' in item) return <OnCalendar item={item} actions={props.actions} />;
  const { object } = item;
  if (!object) return null;
  const dragging = props.drag.isDragging(object, props.day) ? ' is-dragging' : '';
  const done = item.kind === 'todo' && item.task.state === 'done' ? ' done' : '';
  // The Daily note is its day: it cannot move to another, and the day's number already says the date.
  const act = item.kind === 'daily' ? { onClick: () => props.actions.openDay(props.day) } : handle(props, object);
  return (
    <button type="button" className={`app-event${done}${dragging}`} style={hue(props.typeById.get(object.typeId)?.color)} {...act}>
      <Dot />
      <span className="app-event__lb">{item.kind === 'daily' ? 'Daily note' : objectLabel(object.title)}</span>
    </button>
  );
}

/** A to-do with its box: a Task object is a chip in its type's color, one written in a note a plain line. */
function Todo({ item: { task, object }, ...props }: Props & { item: Extract<CalendarItem, { kind: 'todo' }> }): ReactElement {
  const text = task.text || 'Untitled';
  const dragging = object && props.drag.isDragging(object, props.day) ? ' is-dragging' : '';
  return (
    <div className={`app-event app-event--todo${task.state === 'done' ? ' done' : ''}${dragging}`} style={object ? hue(props.typeById.get(object.typeId)?.color) : undefined}>
      <TriCheckbox state={task.state} ariaLabel={text} onCycle={() => props.actions.tick(task)} />
      <button type="button" className="app-event__open" {...(object ? handle(props, object) : { onClick: () => props.actions.openTask(task) })}>
        <span className="app-event__lb">{!object && task.time ? <Time at={task.time} /> : null}{object ? objectLabel(object.title) : text}</span>
      </button>
    </div>
  );
}

/** Everything on a day, its to-dos with their boxes: the week and the 3 days. */
export function DayItems(props: Props): ReactElement {
  return (
    <div className="app-cell__events">
      {props.items.map((item) => (item.kind === 'todo' ? <Todo key={item.key} {...props} item={item} /> : <Chip key={item.key} {...props} item={item} />))}
    </div>
  );
}

/** A day of the month in at most `cap` lines: its chips, its to-dos in one line, and what did not fit as a count. */
export function MonthItems({ cap, ...props }: Props & { cap: number }): ReactElement {
  const { day, actions } = props;
  const { chips, todos, more } = monthLines(props.items, cap);
  const [first] = todos;
  return (
    <div className="app-cell__events">
      {chips.map((item) => <Chip key={item.key} {...props} item={item} />)}
      {first ? (
        <button
          type="button" className="app-event app-event--plain"
          aria-label={todos.length > 1 ? `${todos.length} to-dos on ${shortDate(day)}` : undefined}
          onClick={() => (todos.length > 1 ? actions.openDay(day) : actions.openTask(first))}
        >
          <Dot />
          <span className="app-event__lb">
            {todos.length > 1 ? `${todos.length} to-dos` : <>{first.time ? <Time at={first.time} /> : null}{first.text || 'Untitled'}</>}
          </span>
        </button>
      ) : null}
      {more > 0 ? (
        <button type="button" className="app-cal-more" data-more={day} aria-label={`+${more} more on ${shortDate(day)}`} onClick={() => actions.openDay(day)}>+{more} more</button>
      ) : null}
    </div>
  );
}
