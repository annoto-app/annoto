import { useEffect, useMemo, useState } from 'react';
import { useCalendarSelector } from '../../stores/CalendarContext';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useNav } from '../../stores/NavContext';
import { monthGrid, objectsByDay, periodTitle, shiftAnchor, viewDays, type CalendarMode } from '../../lib/date/calendar';
import { useFirstWeekday } from '../../lib/date/firstWeekday';
import { useIsPhone } from '../../hooks/usePhone';
import { useToday } from '../../hooks/useToday';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { Tabs } from '../ui/Tabs';
import { ChevronLeft, ChevronRight } from '../../lib/icons/ui';
import { ViewShell } from '../shell/ViewShell';
import { MonthGrid, DayColumns } from './CalendarDays';
import { useReschedule } from './useReschedule';
import { dayContents } from '../../lib/calendar/dayContents';
import { runHomeUndo } from '../home/undoToast';
import { useTodoActions } from './useTodoActions';
import { useMeetingActions } from '../meeting/useMeetingActions';
import type { ItemActions } from './DayItems';
import { isTyping } from '../../lib/keymap/isTyping';
import { weekOf } from '../../lib/review/week';

// The last view, per device (like the theme and the sidebar width).
const MODE_KEY = 'annoto-calendar-view';
const MODES: { id: CalendarMode; label: string; key: string; period: string }[] = [
  { id: 'month', label: 'Month', key: 'M', period: 'month' },
  { id: 'week', label: 'Week', key: 'W', period: 'week' },
  { id: '3day', label: '3 days', key: '3', period: '3 days' },
];

function readMode(): CalendarMode {
  try {
    const v = localStorage.getItem(MODE_KEY);
    return MODES.find((m) => m.id === v)?.id ?? 'month';
  } catch {
    return 'month';
  }
}

export function CalendarView() {
  const objects = useWorkspaceSelector((s) => s.objects);
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const dailyNoteTypeId = useWorkspaceSelector((s) => s.dailyNoteTypeId);
  const tasks = useWorkspaceSelector((s) => s.tasks);
  const occurrences = useCalendarSelector((s) => s.days);
  const loadDays = useCalendarSelector((s) => s.loadDays);
  const calendars = useCalendarSelector((s) => s.calendars);
  const links = useCalendarSelector((s) => s.noteLinks);
  const { openTarget } = useNav();

  const phone = useIsPhone();
  const today = useToday();
  const first = useFirstWeekday();
  const [mode, setModeState] = useState<CalendarMode>(readMode);
  // The day the view is about: its month, the week holding it, or the first of the 3 days.
  const [anchor, setAnchor] = useState(today);
  const { shown, move } = useReschedule(objects, today);

  const byDay = useMemo(() => objectsByDay(shown, objectTypes, dailyNoteTypeId), [shown, objectTypes, dailyNoteTypeId]);
  const typeById = useMemo(() => new Map(objectTypes.map((t) => [t.id, t])), [objectTypes]);
  const current = MODES.find((m) => m.id === mode) ?? MODES[0];
  const [year, month] = anchor.split('-').map(Number);
  const weeks = useMemo(() => (mode === 'month' ? monthGrid(year, month, first) : [viewDays(mode, anchor, first)]), [mode, year, month, anchor, first]);
  const days = useMemo(() => weeks.flat(), [weeks]);
  useEffect(() => { void loadDays(days); }, [days, loadDays]);

  // Done here, a to-do keeps its place, crossed out: a wrong tick is one click from undone.
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set());
  const contents = useMemo(
    () => dayContents({ days, byDay, objects: shown, types: objectTypes, dailyNoteTypeId, tasks, ticked, occurrences, calendars, links }),
    [days, byDay, shown, objectTypes, dailyNoteTypeId, tasks, ticked, occurrences, calendars, links],
  );
  const todos = useTodoActions();
  const { openNotes } = useMeetingActions(today);
  const itemActions: ItemActions = {
    openObject: (objectId) => openTarget({ kind: 'object', objectId }),
    openDay: (date) => openTarget({ kind: 'day', date }),
    openMeeting: (occ, day) => void openNotes(occ, day),
    tick: (task) => { setTicked((held) => new Set(held).add(task.taskId)); void todos.cycle(task); },
    openTask: todos.open,
  };

  function setMode(next: CalendarMode) {
    setModeState(next);
    try { localStorage.setItem(MODE_KEY, next); } catch { /* the view holds until the app closes */ }
  }

  // M / W / 3 pick the view, T is today, ←/→ step, ⌘Z undoes the last move or done to-do while its toast shows.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTyping(e.target)) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        if (runHomeUndo()) e.preventDefault();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();
      const picked = MODES.find((m) => m.key.toLowerCase() === key);
      if (picked) setMode(picked.id);
      else if (key === 't') setAnchor(today);
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') setAnchor((a) => shiftAnchor(mode, a, e.key === 'ArrowLeft' ? -1 : 1));
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, today]);

  const review = mode === 'week' && (
    <Button variant="ghost" size="sm" data-tooltip="Read this week back" aria-description="Read this week back" onClick={() => openTarget({ kind: 'week', start: weekOf(anchor, first) })}>
      Review week
    </Button>
  );
  const modes = (
    <Tabs
      variant="segmented"
      tabs={MODES.map((m) => ({ id: m.id, label: m.label, tooltip: m.label, shortcut: m.key }))}
      value={mode}
      onChange={(id) => setMode(id as CalendarMode)}
    />
  );
  const actions = (
    <>
      {phone ? null : review}
      {phone ? null : modes}
      <Button variant="secondary" size="sm" data-tooltip="Go to today" data-tooltip-kbd="T" onClick={() => setAnchor(today)}>Today</Button>
      <IconButton label={`Previous ${current.period}`} shortcut="←" onClick={() => setAnchor((a) => shiftAnchor(mode, a, -1))}>
        <ChevronLeft size={16} />
      </IconButton>
      <IconButton label={`Next ${current.period}`} shortcut="→" onClick={() => setAnchor((a) => shiftAnchor(mode, a, 1))}>
        <ChevronRight size={16} />
      </IconButton>
    </>
  );

  const grid = { today, contents, typeById, actions: itemActions, onMove: (...args: Parameters<typeof move>) => void move(...args) };

  return (
    <ViewShell label="Calendar" heading={periodTitle(mode, anchor, first)} title={periodTitle(mode, anchor, first)} actions={actions}>
      {phone ? <div className="app-cal-modes">{modes}{review}</div> : null}
      {mode === 'month'
        ? <MonthGrid {...grid} weeks={weeks} month={month} />
        : <DayColumns {...grid} days={days} />}
    </ViewShell>
  );
}
