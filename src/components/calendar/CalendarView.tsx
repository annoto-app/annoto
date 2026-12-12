import { useCallback, useEffect, useMemo, useState } from 'react';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useNav } from '../../stores/NavContext';
import { monthGrid, objectsByDay, periodTitle, shiftAnchor, viewDays, type CalendarMode } from '../../lib/date/calendar';
import { useToday } from '../../hooks/useToday';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { Tabs } from '../ui/Tabs';
import { ChevronLeft, ChevronRight } from '../../lib/icons/ui';
import { ViewShell } from '../shell/ViewShell';
import { MonthGrid } from './CalendarDays';
import { useReschedule } from './useReschedule';
import { usePlan } from './usePlan';
import { PlanDays } from './PlanDays';
import type { ViewTarget } from '../../lib/nav/target';
import { DsIcon } from '../../lib/icons/DsIcon';
import { isTyping } from '../../lib/keymap/isTyping';
import { weekStart } from '../../lib/review/week';

// The last view, and whether the To plan list shows, per device (like the theme and the sidebar width).
const MODE_KEY = 'annoto-calendar-view';
const PANEL_KEY = 'annoto-plan-panel';
const MODES: { id: CalendarMode; label: string; key: string; period: string }[] = [
  { id: 'day', label: 'Day', key: 'D', period: 'day' },
  { id: '3day', label: '3 days', key: '3', period: '3 days' },
  { id: 'week', label: 'Week', key: 'W', period: 'week' },
  { id: 'month', label: 'Month', key: 'M', period: 'month' },
];

function readMode(): CalendarMode {
  try {
    const v = localStorage.getItem(MODE_KEY);
    return MODES.find((m) => m.id === v)?.id ?? 'month';
  } catch {
    return 'month';
  }
}

function readPanel(): boolean {
  try {
    return localStorage.getItem(PANEL_KEY) !== 'hidden';
  } catch {
    return true;
  }
}

/** The Calendar. `target` can open it on a view and a day ("Plan the day" opens today's Day view). */
export function CalendarView({ target }: { target?: Extract<ViewTarget, { kind: 'calendar' }> } = {}) {
  const objects = useWorkspaceSelector((s) => s.objects);
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const dailyNoteTypeId = useWorkspaceSelector((s) => s.dailyNoteTypeId);
  const { openTarget } = useNav();

  const today = useToday();
  const [mode, setModeState] = useState<CalendarMode>(() => target?.mode ?? readMode());
  // The day the view is about: its month, the week holding it, or the first of the 3 days.
  const [anchor, setAnchor] = useState(target?.date ?? today);
  const { shown, move, undo } = useReschedule(objects, today);
  const plan = usePlan(today);
  const [showPanel, setShowPanelState] = useState(readPanel);

  // Opened on a view and a day: each time it is opened so, also when it already shows something else.
  const [opened, setOpened] = useState(target);
  if (opened !== target) {
    setOpened(target);
    if (target?.mode) setModeState(target.mode);
    if (target?.date) setAnchor(target.date);
  }

  const byDay = useMemo(() => objectsByDay(shown, objectTypes, dailyNoteTypeId), [shown, objectTypes, dailyNoteTypeId]);
  const typeById = useMemo(() => new Map(objectTypes.map((t) => [t.id, t])), [objectTypes]);
  const current = MODES.find((m) => m.id === mode) ?? MODES[0];

  function setMode(next: CalendarMode) {
    setModeState(next);
    try { localStorage.setItem(MODE_KEY, next); } catch { /* the view holds until the app closes */ }
  }
  const togglePanel = useCallback(() => setShowPanelState((on) => {
    try { localStorage.setItem(PANEL_KEY, on ? 'hidden' : 'shown'); } catch { /* holds until the app closes */ }
    return !on;
  }), []);

  // D / 3 / W / M pick the view, T is today, ←/→ step, P shows or hides To plan, ⌘Z undoes the last change while
  // its toast shows.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTyping(e.target)) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        if (plan.undo() || undo()) e.preventDefault();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();
      const picked = MODES.find((m) => m.key.toLowerCase() === key);
      if (picked) setMode(picked.id);
      else if (key === 't') setAnchor(today);
      else if (key === 'p' && mode !== 'month') togglePanel();
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') setAnchor((a) => shiftAnchor(mode, a, e.key === 'ArrowLeft' ? -1 : 1));
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, today, undo, plan, togglePanel]);

  const actions = (
    <>
      {mode === 'week' && (
        <Button variant="ghost" size="sm" data-tooltip="This week's review, Monday to Sunday" aria-description="This week's review, Monday to Sunday" onClick={() => openTarget({ kind: 'week', start: weekStart(viewDays('week', anchor)[1]) })}>
          Review week
        </Button>
      )}
      {mode !== 'month' && (
        <IconButton label={showPanel ? 'Hide To plan' : 'Show To plan'} shortcut="P" active={showPanel} aria-pressed={showPanel} onClick={togglePanel}>
          <DsIcon name="Panel" size={16} />
        </IconButton>
      )}
      <Tabs
        variant="segmented"
        tabs={MODES.map((m) => ({ id: m.id, label: m.label, tooltip: m.label, shortcut: m.key }))}
        value={mode}
        onChange={(id) => setMode(id as CalendarMode)}
      />
      <Button variant="secondary" size="sm" data-tooltip="Go to today" data-tooltip-kbd="T" onClick={() => setAnchor(today)}>Today</Button>
      <IconButton label={`Previous ${current.period}`} shortcut="←" onClick={() => setAnchor((a) => shiftAnchor(mode, a, -1))}>
        <ChevronLeft size={16} />
      </IconButton>
      <IconButton label={`Next ${current.period}`} shortcut="→" onClick={() => setAnchor((a) => shiftAnchor(mode, a, 1))}>
        <ChevronRight size={16} />
      </IconButton>
    </>
  );

  const days = { today, byDay, typeById, dailyNoteTypeId, openTarget, onMove: (...args: Parameters<typeof move>) => void move(...args) };
  const [year, month] = anchor.split('-').map(Number);

  return (
    <ViewShell label="Calendar" title={periodTitle(mode, anchor)} actions={actions}>
      {mode === 'month'
        ? <MonthGrid {...days} weeks={monthGrid(year, month)} month={month} />
        : <PlanDays {...days} days={viewDays(mode, anchor)} plan={plan} showPanel={showPanel} onFollow={setAnchor} />}
    </ViewShell>
  );
}
