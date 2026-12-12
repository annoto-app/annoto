import { useEffect, useRef, useState, type CSSProperties, type RefObject, type DragEvent, type KeyboardEvent, type ReactElement, type ReactNode } from 'react';
import type { AllDayChip } from '../../lib/calendar/today';
import { asTypeColor } from '../../lib/typeColor';
import { objectLabel } from '../../lib/objectLabel';
import { addDays, shortDate } from '../../lib/date/day';
import type { AnnotoObject, ObjectType } from '../../types/domain';
import type { ViewTarget } from '../../lib/nav/target';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
// Alt+arrows on a focused item: the keyboard way to drag it a day, or a week.
const NUDGE: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

export interface DaysProps {
  today: string;
  byDay: Map<string, AnnotoObject[]>;
  typeById: Map<string, ObjectType>;
  dailyNoteTypeId: string | null;
  openTarget: (t: ViewTarget) => void;
  onMove: (o: AnnotoObject, type: ObjectType, from: string, to: string) => void;
  /** All-day events from the person's calendars, by day: shown first, read only. */
  allDay?: Map<string, AllDayChip[]>;
}

/** Drag state shared by every day: the item in flight and the day it hovers. */
function useDayDrag({ byDay, typeById, dailyNoteTypeId, onMove }: DaysProps, root: RefObject<HTMLDivElement | null>) {
  const [dragging, setDragging] = useState<{ o: AnnotoObject; from: string } | null>(null);
  const [overDay, setOverDay] = useState<string | null>(null);
  // The item a keyboard move should focus once it shows on its new day.
  const focusKey = useRef<string | null>(null);

  useEffect(() => {
    if (!focusKey.current) return;
    const el = [...(root.current?.querySelectorAll<HTMLElement>('[data-item]') ?? [])].find((e) => e.dataset.item === focusKey.current);
    if (el) { el.focus(); focusKey.current = null; }
  }, [byDay, root]);

  const end = () => { setDragging(null); setOverDay(null); };
  // Daily notes are their date: only an object a date property places can move.
  const typeOf = (o: AnnotoObject) => (o.typeId === dailyNoteTypeId ? undefined : typeById.get(o.typeId));

  const itemDrag = (o: AnnotoObject, day: string) => {
    const type = typeOf(o);
    if (!type) return {};
    return {
      draggable: true,
      onDragStart: (e: DragEvent) => {
        // WebKit needs some data set for the drag to start at all.
        e.dataTransfer?.setData('text/plain', o.id);
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
        setDragging({ o, from: day });
      },
      onDragEnd: end,
      onKeyDown: (e: KeyboardEvent) => {
        const delta = NUDGE[e.key];
        if (!e.altKey || delta === undefined) return;
        e.preventDefault();
        const to = addDays(day, delta);
        focusKey.current = `${o.id}@${to}`;
        onMove(o, type, day, to);
      },
    };
  };

  const dropTarget = (day: string) => ({
    'data-day': day,
    onDragOver: (e: DragEvent) => {
      if (!dragging) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      setOverDay(day);
    },
    onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOverDay(null); },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      const d = dragging;
      end();
      const type = d && typeOf(d.o);
      if (d && type) onMove(d.o, type, d.from, day);
    },
  });

  const dayClass = (day: string) => (overDay === day && dragging?.from !== day ? ' drag-over' : '');
  const isDragging = (o: AnnotoObject, day: string) => dragging?.o.id === o.id && dragging.from === day;
  return { itemDrag, dropTarget, dayClass, isDragging };
}

type Drag = ReturnType<typeof useDayDrag>;

function DayItems({ day, props, drag }: { day: string; props: DaysProps; drag: Drag }): ReactElement {
  const { byDay, typeById, openTarget, allDay } = props;
  return (
    <div className="app-cell__events">
      {(allDay?.get(day) ?? []).map(({ occ, color }) => {
        const c = asTypeColor(color) ?? 'slate';
        return (
          <span key={occ.key} className="app-event app-event--ro" style={{ '--_s': `var(--type-${c}-solid)`, '--_b': `var(--type-${c}-soft)` } as CSSProperties}>
            <span className="app-event__dot" aria-hidden="true" />
            <span className="app-event__lb">{occ.title}</span>
          </span>
        );
      })}
      {(byDay.get(day) ?? []).map((o) => {
        const color = asTypeColor(typeById.get(o.typeId)?.color ?? undefined);
        const style = color
          ? ({ '--_s': `var(--type-${color}-solid)`, '--_b': `var(--type-${color}-soft)` } as CSSProperties)
          : undefined;
        return (
          <button
            key={o.id}
            type="button"
            data-item={`${o.id}@${day}`}
            className={`app-event${drag.isDragging(o, day) ? ' is-dragging' : ''}`}
            style={style}
            onClick={() => openTarget({ kind: 'object', objectId: o.id })}
            {...drag.itemDrag(o, day)}
          >
            <span className="app-event__dot" aria-hidden="true" />
            {/* the day number already says the date: a daily note just says what it is */}
            <span className="app-event__lb">{o.title === day ? 'Daily note' : objectLabel(o.title)}</span>
          </button>
        );
      })}
    </div>
  );
}

/** The month grid: 6 Sunday-first weeks; days outside `month` are muted. */
export function MonthGrid({ weeks, month, ...props }: DaysProps & { weeks: string[][]; month: number }): ReactElement {
  const root = useRef<HTMLDivElement>(null);
  const drag = useDayDrag(props, root);
  return (
    <div className="app-cal" ref={root}>
      <div className="app-cal-grid app-cal-dow">
        {WEEKDAYS.map((w) => <div key={w} className="app-dow">{w}</div>)}
      </div>
      <div className="app-cal-grid app-cal-body">
        {weeks.flat().map((iso) => {
          const inMonth = Number(iso.split('-')[1]) === month;
          const cls = `app-cell${inMonth ? '' : ' muted'}${iso === props.today ? ' today' : ''}${drag.dayClass(iso)}`;
          return (
            <div key={iso} className={cls} {...drag.dropTarget(iso)}>
              <button type="button" className="app-cell__n" aria-label={`Open ${iso}`} onClick={() => props.openTarget({ kind: 'day', date: iso })}>
                {Number(iso.split('-')[2])}
              </button>
              <DayItems day={iso} props={props} drag={drag} />
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Day columns, one per day with the same items the month grid shows. With `children` (the Plan's time grid) the
 *  columns are a header that stays on top while the grid under it scrolls, `lead` (the hours gutter) before them. */
export function DayColumns({ days, children, lead, scrollRef, ...props }: DaysProps & {
  days: string[];
  children?: ReactNode;
  lead?: ReactNode;
  scrollRef?: (el: HTMLDivElement | null) => void;
}): ReactElement {
  const root = useRef<HTMLDivElement>(null);
  const drag = useDayDrag(props, root);
  const ref = (el: HTMLDivElement | null) => { root.current = el; scrollRef?.(el); };
  return (
    <div className={`app-cal app-cal--cols${children ? ' app-cal--plan' : ''}`} ref={ref}>
      <div className="app-cal-cols" style={{ '--_n': days.length } as CSSProperties}>
        {lead}
        {days.map((iso) => (
          <div key={iso} className={`app-cal-col${iso === props.today ? ' today' : ''}${drag.dayClass(iso)}`} {...drag.dropTarget(iso)}>
            <button type="button" className="app-cal-col__head" aria-label={`Open ${shortDate(iso)}`} data-tooltip={`Open ${shortDate(iso)}`} onClick={() => props.openTarget({ kind: 'day', date: iso })}>
              <span className="app-cal-col__w">{WEEKDAYS[new Date(`${iso}T00:00:00Z`).getUTCDay()]}</span>
              <span className="app-cal-col__n">{Number(iso.split('-')[2])}</span>
            </button>
            <DayItems day={iso} props={props} drag={drag} />
          </div>
        ))}
      </div>
      {children}
    </div>
  );
}
