import type { CSSProperties, DOMAttributes, ReactElement } from 'react';
import { TriCheckbox } from '../ui/TriCheckbox';
import type { CalendarItem, MeetingItem } from '../../lib/calendar/dayContents';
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
  /** At most this many lines; the last one then counts the rest and opens the day. */
  cap?: number;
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

/** A meeting: a chip in its calendar's color. An all-day event has no note, so nothing to open. */
function Meeting({ item, open }: { item: MeetingItem; open(): void }): ReactElement {
  if (!item.range) return <div className="app-event" style={hue(item.color)}><Dot /><span className="app-event__lb">{item.occ.title}</span></div>;
  const hint = `${item.range} · ${item.hasNote ? 'Open its note' : 'Make its note'}`;
  return (
    <button type="button" className="app-event" style={hue(item.color)} data-tooltip={hint} aria-description={hint} onClick={open}>
      <Dot />
      <span className="app-event__lb">{item.time ? <Time at={item.time} /> : null}{item.occ.title}</span>
    </button>
  );
}

/** A day's items, the same in the month, the week and the 3 days. */
export function DayItems({ day, items, cap = Infinity, typeById, actions, drag }: Props): ReactElement {
  const shown = items.length > cap ? items.slice(0, cap - 1) : items;
  const more = items.length - shown.length;

  /** What makes a dated object open, drag and take the focus back after a move (CalendarDays, useDayDrag). */
  const handle = (object: AnnotoObject) => ({ 'data-item': `${object.id}@${day}`, onClick: () => actions.openObject(object.id), ...drag.itemDrag(object, day) });
  const line = (item: CalendarItem): ReactElement => {
    if (item.kind === 'meeting') return <Meeting key={item.key} item={item} open={() => actions.openMeeting(item.occ, item.day)} />;
    const { object } = item;
    const color = object ? hue(typeById.get(object.typeId)?.color) : undefined;
    const dragging = object && drag.isDragging(object, day) ? ' is-dragging' : '';
    if (item.kind === 'object') {
      return (
        <button key={item.key} type="button" className={`app-event${dragging}`} style={color} {...handle(item.object)}>
          <Dot />
          <span className="app-event__lb">{objectLabel(item.object.title)}</span>
        </button>
      );
    }
    // A to-do's box stands where the dot does; a Task object has its type's color, a to-do in a note is grey.
    const { task } = item;
    const text = task.text || 'Untitled';
    return (
      <div key={item.key} className={`app-event app-event--todo${task.state === 'done' ? ' done' : ''}${dragging}`} style={color}>
        <TriCheckbox state={task.state} ariaLabel={text} onCycle={() => actions.tick(task)} />
        <button type="button" className="app-event__open" {...(object ? handle(object) : { onClick: () => actions.openTask(task) })}>
          <span className="app-event__lb">{!object && task.time ? <Time at={task.time} /> : null}{object ? objectLabel(object.title) : text}</span>
        </button>
      </div>
    );
  };

  return (
    <div className="app-cell__events">
      {shown.map(line)}
      {more > 0 ? (
        <button type="button" className="app-cal-more" data-more={day} aria-label={`+${more} more on ${shortDate(day)}`} onClick={() => actions.openDay(day)}>+{more} more</button>
      ) : null}
    </div>
  );
}
