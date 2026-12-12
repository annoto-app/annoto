import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import { useCalendarSelector } from '../../stores/CalendarContext';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { dayMeetings, type AllDayChip } from '../../lib/calendar/today';
import type { Occurrence } from '../../lib/calendar/types';
import { addDays } from '../../lib/date/day';
import { revealTodo } from '../../lib/editor/revealTodo';
import { blocksByDay, eventSpan, freeMinutes, nextFreeStart, nudged, SNAP, stretched, WORKDAY_END, WORKDAY_START, type Block, type Slot, type Span } from '../../lib/plan/grid';
import { colorMap, dueFilter, groupColor, groupsOf, groupTasks, matches, type GroupContext } from '../../lib/plan/groups';
import { findProjectType } from '../../lib/home/projects';
import { findPersonType } from '../../lib/calendar/meetingNotes';
import { DEFAULT_DURATION } from '../../lib/tasks/time';
import type { TaskItem } from '../../lib/tasks/types';
import type { TypeColor } from '../../lib/typeColor';
import { useNow } from '../home/useNow';
import { DayColumns, type DaysProps } from './CalendarDays';
import { PlanPanel } from './PlanPanel';
import { usePanelView } from './usePanelView';
import { TimeGrid, type GridEvent } from './TimeGrid';
import { toPlan, type PlanVerb, type usePlan } from './usePlan';
import { usePlanDrag, type PlanDrag } from './usePlanDrag';

const MINUTE_MS = 60_000;
const NO_OCCURRENCES: Occurrence[] = [];
const same = (a: Slot, b: Slot) => a.day === b.day && a.start === b.start && a.duration === b.duration;

interface Props extends DaysProps {
  days: string[];
  plan: ReturnType<typeof usePlan>;
  showPanel: boolean;
  /** Bring `day` into view: a to-do moved or planned off the days on screen. */
  onFollow: (day: string) => void;
}

/** The Calendar's day, 3-day and week views: the day hour by hour with your calendars' events and the to-dos you
 *  planned, and beside it the to-dos still to plan. */
export function PlanDays({ days, plan, showPanel, onFollow, ...days$ }: Props): ReactElement {
  const { today, openTarget } = days$;
  const now = useNow(MINUTE_MS);
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const objects = useWorkspaceSelector((s) => s.objects);
  const tags = useWorkspaceSelector((s) => s.tags);
  const tagsOf = useWorkspaceSelector((s) => s.tagMembership);
  const [view, setView, fold] = usePanelView();
  const calendars = useCalendarSelector((s) => s.calendars);
  const occurrences = useCalendarSelector((s) => s.days);
  const loadDay = useCalendarSelector((s) => s.loadDay);
  const root = useRef<HTMLDivElement>(null);
  const [focusTask, setFocusTask] = useState<string | null>(null);

  useEffect(() => {
    for (const day of days) if (!occurrences[day]) void loadDay(day);
  }, [days, occurrences, loadDay]);

  const { events, allDay } = useMemo(() => {
    const ev = new Map<string, GridEvent[]>();
    const chips = new Map<string, AllDayChip[]>();
    for (const day of days) {
      const { allDay: dayChips, meetings } = dayMeetings(occurrences[day] ?? NO_OCCURRENCES, calendars, day, now);
      chips.set(day, dayChips);
      ev.set(day, meetings.flatMap((m) => {
        const span = eventSpan(m.occ, day);
        return span ? [{ key: `${m.occ.key}|${m.occ.start}`, title: m.occ.title, color: m.color, time: m.time, ...span }] : [];
      }));
    }
    return { events: ev, allDay: chips };
    // The clock only marks meetings past; the grid draws them the same.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days, occurrences, calendars]);

  const blocks = useMemo(() => blocksByDay(plan.tasks, days), [plan.tasks, days]);
  const list = useMemo(() => toPlan(plan.tasks), [plan.tasks]);
  const ctx = useMemo((): GroupContext => ({
    today,
    objectsById: new Map(objects.map((o) => [o.id, o])),
    typesById: new Map(objectTypes.map((t) => [t.id, t])),
    tagsOf,
    tags,
    projectTypeId: findProjectType(objectTypes)?.id ?? null,
    personTypeId: findPersonType(objectTypes)?.id ?? null,
  }), [today, objects, objectTypes, tagsOf, tags]);
  // The list as filtered, in groups; blocks wear their group's colour, given out over every group so a filter does not
  // change them.
  const planned = useMemo(() => [...blocks.values()].flat(), [blocks]);
  const colors = useMemo(
    () => colorMap([...list, ...planned.map((b) => b.task)].flatMap((t) => groupsOf(t, view.groupBy, ctx))),
    [list, planned, view.groupBy, ctx],
  );
  const groups = useMemo(() => {
    const last = days[days.length - 1];
    const kept = list.filter((t) => dueFilter(t, view.show, today, last) && matches(t, groupsOf(t, view.groupBy, ctx), view.query));
    return groupTasks(kept, planned, view.groupBy, ctx, colors);
  }, [list, planned, days, view.show, view.query, view.groupBy, today, ctx, colors]);
  const colorOf = useCallback((task: TaskItem): TypeColor | undefined => groupColor(task, view.groupBy, ctx, colors), [view.groupBy, ctx, colors]);

  /** Puts `task` at `slot` and keeps it in view and in focus. */
  const put = useCallback((task: TaskItem, slot: Slot, verb: PlanVerb, focus = true) => {
    void plan.place(task, slot, verb);
    if (focus) setFocusTask(task.taskId);
    if (!days.includes(slot.day)) onFollow(slot.day);
  }, [plan, days, onFollow]);

  /** The busy stretches of `day`: meetings and planned to-dos (not `except`). */
  const busyOn = useCallback((day: string, except: string): Span[] => [
    ...(events.get(day) ?? []),
    ...(blocksByDay(plan.tasks, [day]).get(day) ?? []).filter((b) => b.task.taskId !== except).map((b) => ({ start: b.start, end: b.start + b.duration })),
  ], [events, plan.tasks]);

  /** The next free time for `task`: on today when it is in view (from now), else on the first day in view (from 9:00);
   *  the day after when that day is full. */
  const planNext = useCallback((task: TaskItem) => {
    const day = days.includes(today) ? today : days[0];
    const from = day === today ? now.getHours() * 60 + now.getMinutes() : WORKDAY_START;
    const start = nextFreeStart(busyOn(day, task.taskId), DEFAULT_DURATION, from);
    if (start !== null) return put(task, { day, start, duration: DEFAULT_DURATION }, 'Planned');
    const next = addDays(day, 1);
    put(task, { day: next, start: nextFreeStart(busyOn(next, task.taskId), DEFAULT_DURATION, WORKDAY_START) ?? WORKDAY_START, duration: DEFAULT_DURATION }, 'Planned');
  }, [days, today, now, busyOn, put]);

  // Planned and free time on the days in view: free between 9:00 and 18:00, from now on today, none on a day gone.
  const summary = useMemo(() => {
    const nowAt = now.getHours() * 60 + now.getMinutes();
    let planned = 0;
    let free = 0;
    for (const day of days) {
      const dayBlocks = blocks.get(day) ?? [];
      planned += dayBlocks.reduce((sum, b) => sum + b.duration, 0);
      if (day < today) continue;
      const busy = [...(events.get(day) ?? []), ...dayBlocks.map((b) => ({ start: b.start, end: b.start + b.duration }))];
      free += freeMinutes(busy, day === today ? Math.max(nowAt, WORKDAY_START) : WORKDAY_START, WORKDAY_END);
    }
    return { planned, free, days };
  }, [days, blocks, events, today, now]);

  const onDrop = useCallback((d: PlanDrag) => {
    if (d.overPanel && d.from) return void plan.unplan(d.task);
    if (!d.slot) return;
    if (!d.from) return put(d.task, d.slot, 'Planned', false);
    if (!same(d.from, d.slot)) put(d.task, d.slot, d.kind === 'resize' ? 'Resized' : 'Moved', false);
  }, [plan, put]);
  const drag = usePlanDrag({ onDrop });

  const open = useCallback((task: TaskItem) => {
    openTarget({ kind: 'object', objectId: task.objectId });
    revealTodo(task.objectId, task.taskId);
  }, [openTarget]);

  const onBlockKey = useCallback((b: Block, e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.target !== e.currentTarget) return;
    const slot: Slot = { day: b.day, start: b.start, duration: b.duration };
    const go = (next: Slot, verb: PlanVerb) => {
      e.preventDefault();
      if (!same(slot, next)) put(b.task, next, verb);
    };
    switch (e.key) {
      case 'ArrowUp': return go(e.shiftKey ? stretched(slot, -SNAP) : nudged(slot, -SNAP), e.shiftKey ? 'Resized' : 'Moved');
      case 'ArrowDown': return go(e.shiftKey ? stretched(slot, SNAP) : nudged(slot, SNAP), e.shiftKey ? 'Resized' : 'Moved');
      case 'ArrowLeft': return go(nudged(slot, 0, (d) => addDays(d, -1)), 'Moved');
      case 'ArrowRight': return go(nudged(slot, 0, (d) => addDays(d, 1)), 'Moved');
      case 'Enter':
      case ' ':
        e.preventDefault();
        void plan.tick(b.task);
        return;
      case 'Delete':
      case 'Backspace':
        e.preventDefault();
        void plan.unplan(b.task);
        setFocusTask(b.task.taskId);
        return;
      case 'o':
      case 'O':
        e.preventDefault();
        open(b.task);
    }
  }, [plan, put, open]);

  // After a keyboard change the to-do keeps focus: its block, or its row once it is back on the list.
  useEffect(() => {
    if (!focusTask) return;
    const el = [...(root.current?.querySelectorAll<HTMLElement>('[data-task]') ?? [])].find((e) => e.dataset.task === focusTask);
    if (!el) return;
    el.focus();
    setFocusTask(null);
  }, [focusTask, blocks, list]);

  return (
    <div className={`plan${showPanel ? '' : ' plan--solo'}`} ref={root}>
      <DayColumns {...days$} days={days} allDay={allDay} lead={<span className="plan-lead" aria-hidden="true" />} scrollRef={drag.scrollerEl}>
        <TimeGrid
          days={days}
          today={today}
          now={now}
          blocks={blocks}
          events={events}
          drag={drag}
          colorOf={colorOf}
          onBlockKey={onBlockKey}
          onTick={(t) => void plan.tick(t)}
          onOpen={open}
        />
      </DayColumns>
      {showPanel && (
        <PlanPanel
          groups={groups}
          total={list.length}
          today={today}
          summary={summary}
          view={view}
          onView={setView}
          onFold={fold}
          drag={drag}
          panelEl={drag.panelEl}
          onPlan={planNext}
          onOpen={open}
        />
      )}
    </div>
  );
}
