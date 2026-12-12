import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { DAY_MINUTES, fitDuration, fitStart, minuteAt, type Slot } from '../../lib/plan/grid';
import type { TaskItem } from '../../lib/tasks/types';

/** Pixels a pointer moves before a press becomes a drag (less is a click). */
const DRAG_THRESHOLD = 4;
/** Within this many pixels of the grid's top or bottom edge a drag scrolls it. */
const EDGE = 32;
const EDGE_STEP = 12;

/** What a drag does: places or moves a to-do, or changes its length (`resize`, from its bottom edge). */
export type DragKind = 'move' | 'resize';

export interface PlanDrag {
  task: TaskItem;
  kind: DragKind;
  /** Where it was on the grid; null when it came from the To plan list. */
  from: Slot | null;
  /** Where it would land; null when it is over nothing it can land on. */
  slot: Slot | null;
  /** Over the To plan list: dropping there takes it off the day. */
  overPanel: boolean;
}

interface Pending {
  task: TaskItem;
  kind: DragKind;
  from: Slot | null;
  duration: number;
  /** Minutes between the pointer and the block's top when it was picked up. */
  grab: number;
  x: number;
  y: number;
  active: boolean;
}

export interface PlanDragHandlers {
  /** Drops `drag` where it is (its slot, or the list). */
  onDrop(drag: PlanDrag): void;
}

const within = (r: DOMRect, x: number, y: number) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;

/**
 * Pointer drags on the Plan: from the To plan list onto a day, a block to another time or day, its bottom edge to
 * change its length, and a block back onto the list. Columns register with `dayEl`; the list with `panelEl`.
 * Escape cancels. ponytail: pointer events, not HTML drag and drop, which cannot resize and gives no pointer height.
 */
export function usePlanDrag({ onDrop }: PlanDragHandlers) {
  const columns = useRef(new Map<string, HTMLElement>());
  const panel = useRef<HTMLElement | null>(null);
  const scroller = useRef<HTMLElement | null>(null);
  const pending = useRef<Pending | null>(null);
  // An active drag just ended: the click the browser sends after it is not a press.
  const dragged = useRef(false);
  const [drag, setDrag] = useState<PlanDrag | null>(null);
  const handlers = useRef({ onDrop });
  useLayoutEffect(() => { handlers.current = { onDrop }; });

  const dayEl = useCallback((day: string) => (el: HTMLElement | null) => {
    if (el) columns.current.set(day, el);
    else columns.current.delete(day);
  }, []);
  const panelEl = useCallback((el: HTMLElement | null) => { panel.current = el; }, []);
  const scrollerEl = useCallback((el: HTMLElement | null) => { scroller.current = el; }, []);

  /** Where the pointer at (x, y) would put the drag. */
  const locate = useCallback((p: Pending, x: number, y: number): PlanDrag => {
    const base = { task: p.task, kind: p.kind, from: p.from };
    const list = panel.current?.getBoundingClientRect();
    if (p.kind === 'move' && list && within(list, x, y)) return { ...base, slot: null, overPanel: true };
    for (const [day, el] of columns.current) {
      const r = el.getBoundingClientRect();
      if (x < r.left || x > r.right) continue;
      const minute = minuteAt(y - r.top, r.height);
      if (p.kind === 'resize' && p.from) {
        // The length follows the pointer on the block's own day.
        return { ...base, slot: { ...p.from, duration: fitDuration(p.from.start, minute - p.from.start) }, overPanel: false };
      }
      return { ...base, slot: { day, start: fitStart(minute - p.grab, p.duration), duration: p.duration }, overPanel: false };
    }
    return { ...base, slot: null, overPanel: false };
  }, []);

  const end = useCallback(() => {
    pending.current = null;
    setDrag(null);
  }, []);

  useEffect(() => {
    const move = (e: PointerEvent) => {
      const p = pending.current;
      if (!p) return;
      if (!p.active && Math.hypot(e.clientX - p.x, e.clientY - p.y) < DRAG_THRESHOLD) return;
      p.active = true;
      // Near the top (under the day headers) or the bottom of the grid, it scrolls.
      const s = scroller.current;
      if (s) {
        const r = s.getBoundingClientRect();
        const top = s.querySelector('.app-cal-cols')?.getBoundingClientRect().bottom ?? r.top;
        if (e.clientX >= r.left && e.clientX <= r.right) {
          if (e.clientY < top + EDGE) s.scrollTop -= EDGE_STEP;
          else if (e.clientY > r.bottom - EDGE) s.scrollTop += EDGE_STEP;
        }
      }
      setDrag(locate(p, e.clientX, e.clientY));
    };
    const up = (e: PointerEvent) => {
      const p = pending.current;
      if (!p) return;
      if (!p.active) return end();
      const dropped = locate(p, e.clientX, e.clientY);
      end();
      // The click the browser sends right after the drag is not a press; a later one is.
      dragged.current = true;
      setTimeout(() => { dragged.current = false; }, 0);
      handlers.current.onDrop(dropped);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !pending.current) return;
      e.preventDefault();
      e.stopPropagation();
      end();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', end);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('keydown', key, true);
    };
  }, [locate, end]);

  /** Starts a possible drag of `task` from a press: a block (`from` its slot) or a row of the list (`from` null). */
  const press = useCallback((e: ReactPointerEvent, task: TaskItem, kind: DragKind, from: Slot | null, duration: number) => {
    if (e.button !== 0) return;
    dragged.current = false;
    // A block is grabbed where the pointer is on it; a row from the list hangs from its top.
    const column = from ? columns.current.get(from.day)?.getBoundingClientRect() : undefined;
    const grab = from && column ? Math.max(0, Math.min(duration, minuteAt(e.clientY - column.top, column.height) - from.start)) : 0;
    pending.current = { task, kind, from, duration: Math.min(duration, DAY_MINUTES), grab, x: e.clientX, y: e.clientY, active: false };
  }, []);

  /** True once after a drag ended: its trailing click is not a press. */
  const wasDrag = useCallback(() => {
    const was = dragged.current;
    dragged.current = false;
    return was;
  }, []);

  return { drag, press, wasDrag, dayEl, panelEl, scrollerEl };
}

export type PlanDragApi = ReturnType<typeof usePlanDrag>;
