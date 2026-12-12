import { useEffect, useRef, type CSSProperties, type KeyboardEvent, type ReactElement } from 'react';
import { DAY_MINUTES, layOut, type Block, type Slot } from '../../lib/plan/grid';
import { formatTimeRange, timeAt } from '../../lib/tasks/time';
import type { TaskItem } from '../../lib/tasks/types';
import type { TypeColor } from '../../lib/typeColor';
import { asTypeColor } from '../../lib/typeColor';
import { Checkbox } from '../ui/Checkbox';
import type { PlanDragApi } from './usePlanDrag';

const HOURS = Array.from({ length: 23 }, (_, i) => i + 1);
const HOUR_LABEL = new Intl.DateTimeFormat(undefined, { hour: 'numeric' });
/** The grid opens scrolled to here on a day that is not today (8:00), and an hour before now on today. */
const FIRST_HOUR = 8;

/** A timed event from the person's calendars: read only. */
export interface GridEvent { key: string; title: string; start: number; end: number; color: string; time: string }

interface Props {
  days: string[];
  today: string;
  now: Date;
  blocks: Map<string, Block[]>;
  events: Map<string, GridEvent[]>;
  drag: PlanDragApi;
  colorOf: (task: TaskItem) => TypeColor | undefined;
  onBlockKey: (block: Block, e: KeyboardEvent) => void;
  onTick: (task: TaskItem) => void;
  onOpen: (task: TaskItem) => void;
}

const hue = (c: string | undefined): CSSProperties => {
  const color = asTypeColor(c) ?? 'slate';
  return { '--_s': `var(--type-${color}-solid)`, '--_b': `var(--type-${color}-soft)` } as CSSProperties;
};
const place = (start: number, end: number, lane = 0, lanes = 1): CSSProperties =>
  ({ '--_t': start / 60, '--_h': Math.max(end - start, 15) / 60, '--_l': lane, '--_w': lanes } as CSSProperties);
const minutesNow = (now: Date) => now.getHours() * 60 + now.getMinutes();

type Item = { kind: 'event'; ev: GridEvent; start: number; end: number } | { kind: 'block'; block: Block; start: number; end: number };

/** One planned to-do: tick it, drag it, drag its bottom edge, or use the keys (see onBlockKey). */
function BlockView({ block, lane, lanes, drag, color, onKey, onTick, onOpen }: {
  block: Block; lane: number; lanes: number; drag: PlanDragApi; color: TypeColor | undefined;
  onKey: (e: KeyboardEvent) => void; onTick: () => void; onOpen: () => void;
}): ReactElement {
  const { task, start, duration } = block;
  const done = task.state === 'done';
  const time = formatTimeRange(timeAt(start), duration);
  const from: Slot = { day: block.day, start, duration };
  const dragging = drag.drag?.task.taskId === task.taskId;
  return (
    <div
      className={`plan-block${done ? ' is-done' : ''}${dragging ? ' is-dragging' : ''}${duration < 30 ? ' is-short' : ''}`}
      style={{ ...place(start, start + duration, lane, lanes), ...hue(color) }}
      tabIndex={0}
      role="group"
      aria-roledescription="planned to-do"
      aria-label={`${task.text}, ${time}${done ? ', done' : ''}`}
      aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight Shift+ArrowUp Shift+ArrowDown Enter Space Delete O"
      data-task={task.taskId}
      data-tooltip="Drag to move it, its bottom edge to change how long. Double-click opens its note."
      aria-description="Arrows move it, Shift and arrows change how long, Enter ticks it, Delete takes it off the day, O opens its note."
      onPointerDown={(e) => drag.press(e, task, 'move', from, duration)}
      onDoubleClick={onOpen}
      onKeyDown={onKey}
    >
      <span className="plan-block__check" onPointerDown={(e) => e.stopPropagation()}>
        <Checkbox checked={done} onChange={onTick} aria-label={`Done: ${task.text}`} />
      </span>
      <span className="plan-block__body">
        <span className="plan-block__t">{task.text}</span>
        <span className="plan-block__time">{time}</span>
      </span>
      <span className="plan-block__grip" aria-hidden="true" onPointerDown={(e) => { e.stopPropagation(); drag.press(e, task, 'resize', from, duration); }} />
    </div>
  );
}

/** The day, hour by hour, for each of `days`: calendar events, planned to-dos side by side, and a line at now. */
export function TimeGrid({ days, today, now, blocks, events, drag, colorOf, onBlockKey, onTick, onOpen }: Props): ReactElement {
  const body = useRef<HTMLDivElement>(null);

  // Open on the morning, or an hour before now on today.
  const showsToday = days.includes(today);
  useEffect(() => {
    const scroller = body.current?.closest<HTMLElement>('.app-cal--plan');
    const grid = body.current;
    if (!scroller || !grid) return;
    const hour = showsToday ? Math.max(0, now.getHours() - 1) : FIRST_HOUR;
    scroller.scrollTop = (grid.offsetHeight / 24) * hour;
    // Only when the days change: the clock ticking must not scroll the grid back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days.join(), showsToday]);

  const ghost = drag.drag?.slot;
  const nowAt = minutesNow(now);

  return (
    <div className="plan-grid" ref={body} style={{ '--_n': days.length } as CSSProperties}>
      <div className="plan-grid__gutter" aria-hidden="true">
        {HOURS.map((h) => (
          <span key={h} className="plan-grid__hour" style={{ '--_t': h } as CSSProperties}>{HOUR_LABEL.format(new Date(2000, 0, 1, h))}</span>
        ))}
      </div>
      {days.map((day) => {
        const items: Item[] = [
          ...(events.get(day) ?? []).map((ev): Item => ({ kind: 'event', ev, start: ev.start, end: ev.end })),
          ...(blocks.get(day) ?? []).map((block): Item => ({ kind: 'block', block, start: block.start, end: block.start + block.duration })),
        ];
        return (
          <div key={day} className={`plan-day${day === today ? ' is-today' : ''}`} ref={drag.dayEl(day)} data-plan-day={day}>
            {layOut(items).map((it) => (it.kind === 'event'
              ? (
                <div key={`e:${it.ev.key}`} className="plan-ev" style={{ ...place(it.start, it.end, it.lane, it.lanes), ...hue(it.ev.color) }}>
                  <span className="plan-ev__t">{it.ev.title}</span>
                  <span className="plan-ev__time">{it.ev.time}</span>
                </div>
              )
              : (
                <BlockView
                  key={it.block.task.taskId}
                  block={it.block}
                  lane={it.lane}
                  lanes={it.lanes}
                  drag={drag}
                  color={colorOf(it.block.task)}
                  onKey={(e) => onBlockKey(it.block, e)}
                  onTick={() => onTick(it.block.task)}
                  onOpen={() => onOpen(it.block.task)}
                />
              )))}
            {ghost && ghost.day === day && drag.drag && (
              <div className="plan-block plan-block--ghost" style={{ ...place(ghost.start, ghost.start + ghost.duration), ...hue(colorOf(drag.drag.task)) }} aria-hidden="true">
                <span className="plan-block__body">
                  <span className="plan-block__t">{drag.drag.task.text}</span>
                  <span className="plan-block__time">{formatTimeRange(timeAt(ghost.start), ghost.duration)}</span>
                </span>
              </div>
            )}
            {day === today && nowAt < DAY_MINUTES && <div className="plan-now" style={{ '--_t': nowAt / 60 } as CSSProperties} aria-hidden="true" />}
          </div>
        );
      })}
    </div>
  );
}
