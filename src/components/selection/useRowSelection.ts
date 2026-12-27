import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { edgeStep, scroller } from '../collection/surfaces/useCardDrag';
import { isTyping } from '../../lib/keymap/isTyping';
import { isMac } from '../../lib/keymap/keymap';

/** How far the pointer goes before a press is a drag, and how far a finger may wobble while it holds. */
const START_PX = 5;
const HOLD_SLOP_PX = 8;
export const HOLD_MS = 450;

/** The rows of the list and table surfaces. */
const ROWS = '.app-srow[data-move], .app-tr[data-move]';
/** Where a press is someone else's: a box to tick, a field, anything floating over the list. */
const OWN_PRESS = 'input, textarea, select, [contenteditable="true"], .an-tri, .date-btn, .cell-date, .an-pop, .many-bar';
/** Where keys are someone else's. */
export const OWN_KEYS = '.an-pop, [role="menu"], [role="dialog"], [aria-modal="true"]';

const rowsIn = (root: RefObject<HTMLElement | null>, rows: string): HTMLElement[] => [...(root.current?.querySelectorAll<HTMLElement>(rows) ?? [])];

const range = (ids: string[], a: string, b: string): string[] => {
  const [i, j] = [ids.indexOf(a), ids.indexOf(b)];
  return i < 0 || j < 0 ? [b] : ids.slice(Math.min(i, j), Math.max(i, j) + 1);
};

/**
 * Many rows at once: drag across them, ⌘ or Ctrl+click one, Shift+click or Shift+arrows for a run, ⌘A for all of them,
 * a long press on a touch screen. The rows are found in `root` by `data-move` (their id), and wear `data-selected`,
 * with `data-sel-first` and `data-sel-last` where a run of them starts and ends. A plain click, a click elsewhere and
 * Esc let go. `described` is the id of the words a screen reader adds to a selected row's controls.
 */
export function useRowSelection(root: RefObject<HTMLElement | null>, described: string, rows: string = ROWS) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const now = useRef(selected);
  const anchor = useRef<string | null>(null);

  const all = useCallback(() => rowsIn(root, rows), [root, rows]);
  const select = useCallback((ids: Iterable<string>) => {
    const next = new Set(ids);
    if (next.size === now.current.size && [...next].every((id) => now.current.has(id))) return;
    now.current = next;
    setSelected(next);
  }, []);
  const clear = useCallback(() => select([]), [select]);

  const paint = useCallback(() => {
    const list = all();
    const on = (el: Element | null | undefined) => !!el?.matches(rows) && now.current.has((el as HTMLElement).dataset.move!);
    for (const row of list) {
      const is = on(row);
      row.toggleAttribute('data-selected', is);
      row.toggleAttribute('data-sel-first', is && !on(row.previousElementSibling));
      row.toggleAttribute('data-sel-last', is && !on(row.nextElementSibling));
      for (const control of row.querySelectorAll('.an-tri input, .app-srow__t')) {
        if (is) control.setAttribute('aria-describedby', described);
        else if (control.getAttribute('aria-describedby') === described) control.removeAttribute('aria-describedby');
      }
    }
    // What left the list (filtered out, another view) is no longer selected.
    if (now.current.size) select(list.map((r) => r.dataset.move!).filter((id) => now.current.has(id)));
  }, [all, rows, described, select]);

  useLayoutEffect(paint);
  // Rows also come and go without this component rendering (a fold opening).
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    el.setAttribute('data-selectable', '');
    const watch = new MutationObserver(paint);
    watch.observe(el, { childList: true, subtree: true });
    return () => watch.disconnect();
  }, [root, paint]);

  useEffect(() => {
    const idOf = (row: HTMLElement) => row.dataset.move!;
    const ids = () => all().map(idOf);
    const rowOf = (node: EventTarget | null): HTMLElement | null => {
      const row = node instanceof Element ? node.closest<HTMLElement>(rows) : null;
      return row && root.current?.contains(row) ? row : null;
    };
    /** The row level with `y`, or the nearest one. */
    const rowAt = (y: number): HTMLElement | undefined => {
      const gap = (el: Element) => { const b = el.getBoundingClientRect(); return y < b.top ? b.top - y : y >= b.bottom ? y - b.bottom + 1 : 0; };
      return all().reduce<HTMLElement | undefined>((best, row) => (!best || gap(row) < gap(best) ? row : best), undefined);
    };
    const toggle = (id: string) => {
      anchor.current = id;
      select(now.current.has(id) ? [...now.current].filter((x) => x !== id) : [...now.current, id]);
    };
    const extend = (id: string, from: string) => {
      anchor.current = from;
      select(range(ids(), from, id));
    };

    /** The click that ends a drag or a long press must not also open the row. */
    let swallow = false;
    let stop: (() => void) | null = null;
    /** A finger is carrying the selection: the page must not scroll under it. Registered up front, or it is too late
     *  to stop a scroll. */
    let held = false;
    const box = root.current;
    const scrolls = (ev: Event) => { if (held) ev.preventDefault(); };
    box?.addEventListener('touchmove', scrolls, { passive: false });

    const press = (e: PointerEvent) => {
      swallow = false;
      const target = e.target instanceof Element ? e.target : null;
      if (!target || !box?.contains(target) || e.button !== 0 || target.closest(OWN_PRESS)) return;
      const start = rowOf(target);
      const control = target.closest('button, a');
      // A button outside the rows (Filter, a column's title) is not where a drag starts.
      if (!start && control) return;
      const touch = e.pointerType === 'touch';
      if (touch && !start) return;
      const [x0, y0] = [e.clientX, e.clientY];
      let [x, y] = [x0, y0];
      let origin = start ? idOf(start) : null;
      let base: string[] = [];
      let dragging = false;
      let frame = 0;
      const before = [...now.current];

      const follow = () => {
        const row = rowAt(y);
        if (row && origin) { anchor.current = origin; select([...base, ...range(ids(), origin, idOf(row))]); }
      };
      const begin = (row: HTMLElement) => {
        dragging = held = swallow = true;
        origin ??= idOf(row);
        base = touch || e.shiftKey || e.metaKey || e.ctrlKey ? before : [];
        window.getSelection()?.removeAllRanges();
        document.documentElement.setAttribute('data-selecting', '');
        const down = scroller(row, 'y');
        const scroll = () => {
          if (down) { const b = down.getBoundingClientRect(); down.scrollTop += edgeStep(y, b.top, b.bottom); }
          follow();
          frame = requestAnimationFrame(scroll);
        };
        follow();
        frame = requestAnimationFrame(scroll);
      };

      // A finger that moves at once is scrolling; one that stays is picking the row up.
      const hold = touch && start ? setTimeout(() => begin(start), HOLD_MS) : undefined;
      const move = (ev: PointerEvent) => {
        [x, y] = [ev.clientX, ev.clientY];
        const far = Math.hypot(x - x0, y - y0);
        if (dragging) return follow(); // now, not at the next frame: the release may come first
        if (touch) { if (far > HOLD_SLOP_PX) end(); return; }
        const over = rowOf(document.elementFromPoint?.(x, y) ?? ev.target);
        // On a row's words a drag along the line is a click or a text selection: it takes reaching another row.
        if (far < START_PX || !over || (control && idOf(over) === origin)) return;
        begin(over);
      };
      const menu = (ev: Event) => { if (touch) ev.preventDefault(); };
      const end = () => {
        clearTimeout(hold);
        cancelAnimationFrame(frame);
        document.documentElement.removeAttribute('data-selecting');
        window.removeEventListener('pointermove', move, true);
        window.removeEventListener('pointerup', end, true);
        window.removeEventListener('pointercancel', end, true);
        held = false;
        window.removeEventListener('contextmenu', menu, true);
        stop = null;
      };
      window.addEventListener('pointermove', move, true);
      window.addEventListener('pointerup', end, true);
      window.addEventListener('pointercancel', end, true);
      window.addEventListener('contextmenu', menu, true);
      stop = () => { if (dragging) select(before); end(); };
    };

    const stopHere = (e: Event) => { e.preventDefault(); e.stopPropagation(); };
    const click = (e: MouseEvent) => {
      if (swallow) { swallow = false; return stopHere(e); }
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest('.many-bar, .an-pop')) return;
      const row = rowOf(target);
      if (row && (e.shiftKey || e.metaKey || e.ctrlKey)) {
        stopHere(e);
        if (e.shiftKey) extend(idOf(row), anchor.current ?? idOf(rowOf(document.activeElement) ?? row));
        else toggle(idOf(row));
        return;
      }
      // A date is changed on its own: what is selected stays.
      if (target?.closest('.date-btn, .cell-date')) return;
      // With a finger there are no modifiers: while some are picked, a tap picks or drops one.
      if (row && now.current.size && (e as PointerEvent).pointerType === 'touch') { stopHere(e); return toggle(idOf(row)); }
      clear();
    };
    /** Shift+click would otherwise select the words between. */
    const mouseDown = (e: MouseEvent) => { if (e.shiftKey && rowOf(e.target)) e.preventDefault(); };

    const key = (e: KeyboardEvent) => {
      swallow = false; // a click made by a key is not the drag's
      if (e.key === 'Escape' && stop) { stopHere(e); return stop(); }
      const target = e.target instanceof Element ? e.target : null;
      if (e.defaultPrevented || isTyping(e.target) || target?.closest(OWN_KEYS)) return;
      const row = rowOf(document.activeElement);
      const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
      if (step && e.shiftKey && row) {
        const list = all();
        const next = list[Math.max(0, Math.min(list.length - 1, list.indexOf(row) + step))];
        stopHere(e);
        extend(idOf(next), now.current.size && anchor.current ? anchor.current : idOf(row));
        // A table's row is focused by its first cell.
        (next.querySelector<HTMLElement>('[role="gridcell"]') ?? next.querySelector<HTMLElement>('.app-srow__t, button'))?.focus();
      } else if (!now.current.size) return;
      else if (e.key === 'Escape') { stopHere(e); clear(); }
      else if (e.key.toLowerCase() === 'a' && (isMac() ? e.metaKey : e.ctrlKey)) { stopHere(e); select(ids()); }
    };

    document.addEventListener('pointerdown', press, true);
    document.addEventListener('click', click, true);
    document.addEventListener('mousedown', mouseDown, true);
    window.addEventListener('keydown', key, true);
    return () => {
      stop?.();
      box?.removeEventListener('touchmove', scrolls);
      document.removeEventListener('pointerdown', press, true);
      document.removeEventListener('click', click, true);
      document.removeEventListener('mousedown', mouseDown, true);
      window.removeEventListener('keydown', key, true);
    };
  }, [root, rows, all, select, clear]);

  return { selected, clear };
}
