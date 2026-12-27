import { useLayoutEffect, useRef, type FocusEvent, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import { runHomeUndo } from '../../home/undoToast';
import { isMac } from '../../../lib/keymap/keymap';

const STEPS: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
/** What has its own answer to a click. */
const CONTROLS = 'a, button, input, label, .an-tri';

/** Where the grid's one tab stop is: a row's id ('' for the header) and a column. */
interface Spot { row: string; col: string }

const rowsOf = (grid: HTMLElement) => [...grid.querySelectorAll<HTMLElement>(':scope > .app-tr')];
const cellsOf = (row: HTMLElement) => [...row.querySelectorAll<HTMLElement>(':scope > [data-col]')];
const spotOf = (cell: HTMLElement): Spot => ({ row: cell.parentElement!.dataset.move ?? '', col: cell.dataset.col! });
const cellAt = (grid: HTMLElement, at: Spot | null) => {
  const row = rowsOf(grid).find((r) => (r.dataset.move ?? '') === at?.row);
  return row ? cellsOf(row).find((c) => c.dataset.col === at!.col) : undefined;
};

/** The cell `dr` rows and `dc` columns away, the table's edges holding. */
function step(grid: HTMLElement, cell: HTMLElement, dr: number, dc: number): HTMLElement {
  const rows = rowsOf(grid);
  const row = cell.parentElement!;
  const clamp = (n: number, max: number) => Math.max(0, Math.min(max, n));
  const to = cellsOf(rows[clamp(rows.indexOf(row) + dr, rows.length - 1)]);
  return to[clamp(cellsOf(row).indexOf(cell) + dc, to.length - 1)];
}

/** What Enter, or typing, does on a cell: its editor opens, its box cycles, its column sorts. False: only read. */
function enter(cell: HTMLElement, edit: (cell: HTMLElement) => void): boolean {
  if (cell.dataset.kind === 'text' || cell.dataset.kind === 'number' || cell.dataset.kind === 'label' || cell.dataset.kind === 'object') { edit(cell); return true; }
  const control = cell.querySelector<HTMLElement>(cell.dataset.kind === 'date' ? '.date-btn' : cell.dataset.kind === 'checkbox' ? '.an-tri input' : '.app-th, .app-srow__t.link');
  control?.click();
  return !!control;
}

/**
 * The keyboard and pointer of a table as a grid: one tab stop, arrows between the cells, Enter or typing to edit,
 * Tab in an editor saving and going right. The cells are found in the DOM (`data-col`), so rows may come, go and
 * sort under it. `edit` opens the editor a cell draws itself (text, number, label, object).
 */
export function useCellGrid(edit: (at: Spot) => void) {
  const grid = useRef<HTMLDivElement>(null);
  const at = useRef<Spot | null>(null);
  /** The cell under the pointer already had the focus when it was pressed: this click is its second. */
  const again = useRef(false);
  const open = (cell: HTMLElement) => edit(spotOf(cell));

  const stopAt = () => {
    const root = grid.current!;
    const cell = cellAt(root, at.current) ?? cellsOf(rowsOf(root)[1] ?? rowsOf(root)[0])[0];
    for (const el of root.querySelectorAll<HTMLElement>('[data-col], a, button, input:not(.cell-input)')) el.tabIndex = el === cell ? 0 : -1;
  };
  useLayoutEffect(stopAt);

  /** Back to a cell once an editor is gone, unless the focus went somewhere on purpose. */
  const back = (spot: Spot) => requestAnimationFrame(() => {
    if (document.activeElement === document.body && grid.current) cellAt(grid.current, spot)?.focus();
  });

  return {
    back,
    props: {
      ref: grid,
      role: 'grid',
      onFocus: (e: FocusEvent) => {
        const cell = (e.target as Element).closest<HTMLElement>('[data-col]');
        if (!cell || !grid.current?.contains(cell)) return;
        at.current = spotOf(cell);
        stopAt();
        // The cell is what holds the focus: a link, a box or a date button hands it over (a closing picker's too).
        if ((e.target as Element).matches('a, button, input:not(.cell-input)')) cell.focus();
      },
      onPointerDown: (e: PointerEvent) => {
        const cell = (e.target as Element).closest<HTMLElement>('[data-col]');
        again.current = !!cell && cell.contains(document.activeElement);
      },
      onClick: (e: MouseEvent) => {
        const target = e.target as Element;
        const cell = target.closest<HTMLElement>('[data-col]');
        if (!cell || !grid.current?.contains(cell) || target.closest(CONTROLS)) return;
        const picker = ['date', 'label', 'object'].includes(cell.dataset.kind ?? '') && target.closest('.cell-value');
        // The header's second click is its button's alone, and a box is ticked on the box.
        if ((picker || again.current) && cell.dataset.kind && cell.dataset.kind !== 'checkbox') enter(cell, open);
        else cell.focus();
      },
      onKeyDown: (e: KeyboardEvent) => {
        const root = grid.current!;
        const target = e.target as HTMLElement;
        const spot = at.current;
        const from = target.closest<HTMLElement>('[data-col]') ?? cellAt(root, spot);
        const field = target.closest('.an-pop, .cell-input') as HTMLElement | null;
        if (field) {
          // An editor keeps its keys; Tab saves what was typed there and goes on.
          if (e.key !== 'Tab' || !spot) return;
          const input = target as HTMLInputElement;
          // A date's picker has buttons under its field: Tab walks them, until a day is typed.
          if (field.querySelector('.an-date') && (target.matches('button') || (!input.value && !e.shiftKey))) return;
          e.preventDefault();
          if (field.matches('.an-pop') && input.value) input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
          const cell = cellAt(root, spot);
          if (cell) step(root, cell, 0, e.shiftKey ? -1 : 1).focus();
          return;
        }
        if (!from || e.defaultPrevented) return;
        const mod = isMac() ? e.metaKey : e.ctrlKey;
        if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) { if (runHomeUndo()) e.preventDefault(); return; }
        const move = STEPS[e.key];
        if (move && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
          e.preventDefault();
          step(root, from, ...move).focus();
          return;
        }
        if (e.key === 'Enter' && mod) { e.preventDefault(); from.parentElement!.querySelector<HTMLElement>('.app-srow__t.link')?.click(); }
        else if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); enter(from, open); }
        else if (e.key === ' ') { e.preventDefault(); from.querySelector<HTMLElement>('.an-tri input')?.click(); }
        // Not prevented: the key lands in the field that has just taken the focus.
        else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey && from.dataset.kind && from.dataset.kind !== 'checkbox') enter(from, open);
      },
    },
  };
}
