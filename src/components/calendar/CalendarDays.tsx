import { useEffect, useRef, useState, type CSSProperties, type RefObject, type DragEvent, type KeyboardEvent, type ReactElement } from 'react';
import { asTypeColor } from '../../lib/typeColor';
import { objectLabel } from '../../lib/objectLabel';
import { addDays, shortDate } from '../../lib/date/day';
import type { AnnotoObject, ObjectType } from '../../types/domain';
import type { ViewTarget } from '../../lib/nav/target';

const WEEKDAY = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' });
const weekdayName = (iso: string): string => WEEKDAY.format(new Date(`${iso}T00:00:00Z`));
// Alt+arrows on a focused item: the keyboard way to drag it a day, or a week.
const NUDGE: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

export interface DaysProps {
  today: string;
  byDay: Map<string, AnnotoObject[]>;
  typeById: Map<string, ObjectType>;
  dailyNoteTypeId: string | null;
  openTarget: (t: ViewTarget) => void;
  onMove: (o: AnnotoObject, type: ObjectType, from: string, to: string) => void;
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
  const { byDay, typeById, openTarget } = props;
  return (
    <div className="app-cell__events">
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

/** The month grid: the weeks the month touches; their days outside `month` are muted. */
export function MonthGrid({ weeks, month, ...props }: DaysProps & { weeks: string[][]; month: number }): ReactElement {
  const root = useRef<HTMLDivElement>(null);
  const drag = useDayDrag(props, root);
  return (
    <div className="app-cal" ref={root}>
      <div className="app-cal-grid app-cal-dow">
        {weeks[0].map((iso) => <div key={iso} className="app-dow">{weekdayName(iso)}</div>)}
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

/** Week and 3-day views: one tall column per day, the same items the month grid shows. */
export function DayColumns({ days, ...props }: DaysProps & { days: string[] }): ReactElement {
  const root = useRef<HTMLDivElement>(null);
  const drag = useDayDrag(props, root);
  return (
    <div className="app-cal app-cal--cols" ref={root}>
      <div className="app-cal-cols" style={{ '--_n': days.length } as CSSProperties}>
        {days.map((iso) => (
          <div key={iso} className={`app-cal-col${iso === props.today ? ' today' : ''}${drag.dayClass(iso)}`} {...drag.dropTarget(iso)}>
            <button type="button" className="app-cal-col__head" aria-label={`Open ${shortDate(iso)}`} data-tooltip={`Open ${shortDate(iso)}`} onClick={() => props.openTarget({ kind: 'day', date: iso })}>
              <span className="app-cal-col__w">{weekdayName(iso)}</span>
              <span className="app-cal-col__n">{Number(iso.split('-')[2])}</span>
            </button>
            <DayItems day={iso} props={props} drag={drag} />
          </div>
        ))}
      </div>
    </div>
  );
}
