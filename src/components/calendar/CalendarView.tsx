import { useMemo, useState, type CSSProperties } from 'react';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useNav } from '../../stores/NavContext';
import { monthGrid, objectsByDay } from '../../lib/date/calendar';
import { useToday } from '../../hooks/useToday';
import { asTypeColor } from '../../lib/typeColor';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { ChevronLeft, ChevronRight } from '../../lib/icons/ui';
import { ViewShell } from '../shell/ViewShell';
import { objectLabel } from '../../lib/objectLabel';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export function CalendarView() {
  const objects = useWorkspaceSelector((s) => s.objects);
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const dailyNoteTypeId = useWorkspaceSelector((s) => s.dailyNoteTypeId);
  const { openTarget } = useNav();

  const today = useToday();
  const [ty, tm] = today.split('-').map(Number);
  const [cursor, setCursor] = useState<{ year: number; month: number }>({ year: ty, month: tm });

  const weeks = useMemo(() => monthGrid(cursor.year, cursor.month), [cursor]);
  const byDay = useMemo(
    () => objectsByDay(objects, objectTypes, dailyNoteTypeId),
    [objects, objectTypes, dailyNoteTypeId],
  );
  const typeById = useMemo(() => new Map(objectTypes.map((t) => [t.id, t])), [objectTypes]);

  function shiftMonth(delta: number) {
    setCursor((c) => {
      const m = c.month + delta;
      if (m < 1) return { year: c.year - 1, month: 12 };
      if (m > 12) return { year: c.year + 1, month: 1 };
      return { year: c.year, month: m };
    });
  }

  function goToday() {
    setCursor({ year: ty, month: tm });
  }

  const actions = (
    <>
      <Button variant="secondary" size="sm" onClick={goToday}>Today</Button>
      <IconButton label="Previous month" onClick={() => shiftMonth(-1)}><ChevronLeft size={16} /></IconButton>
      <IconButton label="Next month" onClick={() => shiftMonth(1)}><ChevronRight size={16} /></IconButton>
    </>
  );

  return (
    <ViewShell label="Calendar" title={`${MONTHS[cursor.month - 1]} ${cursor.year}`} actions={actions}>
      <div className="app-cal">
        <div className="app-cal-grid app-cal-dow">
          {WEEKDAYS.map((w) => <div key={w} className="app-dow">{w}</div>)}
        </div>
        <div className="app-cal-grid app-cal-body">
          {weeks.flat().map((iso) => {
            const inMonth = Number(iso.split('-')[1]) === cursor.month;
            const items = byDay.get(iso) ?? [];
            const dayNum = Number(iso.split('-')[2]);
            const cls = `app-cell${inMonth ? '' : ' muted'}${iso === today ? ' today' : ''}`;
            return (
              <div key={iso} className={cls}>
                <button type="button" className="app-cell__n" aria-label={`Open ${iso}`} onClick={() => openTarget({ kind: 'day', date: iso })}>
                  {dayNum}
                </button>
                <div className="app-cell__events">
                  {items.map((o) => {
                    const color = asTypeColor(typeById.get(o.typeId)?.color ?? undefined);
                    const style = color
                      ? ({ '--_s': `var(--type-${color}-solid)`, '--_b': `var(--type-${color}-soft)` } as CSSProperties)
                      : undefined;
                    return (
                      <button key={o.id} type="button" className="app-event" style={style} onClick={() => openTarget({ kind: 'object', objectId: o.id })}>
                        <span className="app-event__dot" aria-hidden="true" />
                        {/* the day number already says the date: a daily note just says what it is */}
                        <span className="app-event__lb">{o.title === iso ? 'Daily note' : objectLabel(o.title)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </ViewShell>
  );
}
