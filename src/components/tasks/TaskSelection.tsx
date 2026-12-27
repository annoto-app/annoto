import { useEffect, useId, useRef, useState, type ReactElement, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, Check, AlarmClock, Sun } from 'lucide-react';
import { useToday } from '../../hooks/useToday';
import { addDays, shortDate } from '../../lib/date/day';
import { lastInputWasKeyboard } from '../../lib/inputModality';
import { isTyping } from '../../lib/keymap/isTyping';
import type { TaskEdit } from '../../stores/taskBulkActions';
import { useWorkspaceStoreApi } from '../../stores/WorkspaceContext';
import { runHomeUndo, undoToast } from '../home/undoToast';
import { SelectionBar } from '../selection/SelectionBar';
import { useRowSelection } from '../selection/useRowSelection';
import { showToast } from '../toast/toastStore';
import { DatePicker } from '../ui/DatePicker';
import { Popover } from '../ui/Popover';

const many = (n: number) => `${n} ${n === 1 ? 'to-do' : 'to-dos'}`;

interface Props {
  /** What the rows are in; each row's `data-move` is its task id. */
  root: RefObject<HTMLElement | null>;
  /** The ids about to be done, for a list that holds them in place while they leave. */
  onDone?: (ids: string[]) => void;
}

/** Many to-dos at once: selecting them (useRowSelection), the bar, one Undo for the lot. */
export function TaskSelection({ root, onDone }: Props): ReactElement {
  const described = useId();
  const { selected, clear } = useRowSelection(root, described);
  const ws = useWorkspaceStoreApi();
  const today = useToday();
  const [picking, setPicking] = useState(false);
  const count = selected.size;

  async function change(edits: TaskEdit[], said: (n: number) => string): Promise<void> {
    const { back, failed } = await ws.getState().editTasks(edits);
    if (back.length) {
      undoToast(said(back.length), () => void ws.getState().editTasks(back).then((undone) => {
        if (undone.failed) showToast({ key: 'bulk-failed', tone: 'error', duration: null, text: `${many(undone.failed)} couldn't be put back` });
      }));
    } else if (!failed) showToast({ key: 'bulk-none', tone: 'info', text: 'Nothing to change' });
    if (failed) showToast({ key: 'bulk-failed', tone: 'error', duration: null, text: `${many(failed)} couldn't be changed` });
  }

  /** The focus goes on to the first row left alone: the bar it may be in is about to go. */
  function handOn(): void {
    if (!lastInputWasKeyboard()) return;
    const rows = [...(root.current?.querySelectorAll<HTMLElement>('[data-move]:is(.app-srow, .app-tr)') ?? [])];
    const first = rows.findIndex((r) => selected.has(r.dataset.move!));
    const next = rows.slice(first).find((r) => !selected.has(r.dataset.move!)) ?? rows[first - 1] ?? rows[first];
    next?.querySelector<HTMLElement>('.app-srow__t')?.focus({ preventScroll: true });
  }

  function finish(edits: TaskEdit[], said: (n: number) => string): void {
    setPicking(false);
    handOn();
    clear();
    void change(edits, said);
  }

  const done = () => {
    const open = new Set(ws.getState().tasks.filter((t) => t.state !== 'done').map((t) => t.taskId));
    const ids = [...selected];
    onDone?.(ids.filter((id) => open.has(id)));
    finish(ids.map((taskId) => ({ taskId, state: 'done' })), (n) => `${n} done`);
  };
  const moveTo = (date: string) => {
    const day = date === today ? 'today' : date === addDays(today, 1) ? 'tomorrow' : shortDate(date);
    finish([...selected].map((taskId) => ({ taskId, date })), (n) => `${n} moved to ${day}`);
  };

  // The Home's letters, on what is selected; ⌘Z takes back what the toast offers to.
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    keys.current = (e) => {
      if (e.defaultPrevented || isTyping(e.target) || e.altKey || (e.target instanceof Element && e.target.closest('.an-pop, [role="dialog"]'))) return;
      const key = e.key.toLowerCase();
      if (e.metaKey || e.ctrlKey) {
        if (key === 'z' && !e.shiftKey && runHomeUndo()) e.preventDefault();
        return;
      }
      const run = count ? { e: done, t: () => moveTo(today), s: () => moveTo(addDays(today, 1)) }[key] : undefined;
      if (run) { e.preventDefault(); run(); }
    };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <>
      {/* Always in the page, so the count is read out as it changes. */}
      <p className="many-said" role="status">{count ? `${many(count)} selected` : ''}</p>
      {/* The words a selected row's controls are described with. */}
      {createPortal(<span id={described} hidden>Selected</span>, document.body)}
      {count ? (
        <SelectionBar count={count} onClear={() => { handOn(); clear(); }}>
          <button type="button" className="many-bar__act" aria-keyshortcuts="E" onClick={done}><Check size={15} aria-hidden="true" />Done</button>
          <button type="button" className="many-bar__act" aria-keyshortcuts="T" onClick={() => moveTo(today)}><Sun size={15} aria-hidden="true" />Today</button>
          <button type="button" className="many-bar__act" aria-keyshortcuts="S" onClick={() => moveTo(addDays(today, 1))}><AlarmClock size={15} aria-hidden="true" />Tomorrow</button>
          <span data-popover-root="">
            <button type="button" className="many-bar__act" aria-expanded={picking} aria-haspopup="dialog" onClick={() => setPicking((p) => !p)}><CalendarDays size={15} aria-hidden="true" />Date</button>
            {picking ? (
              <Popover label="Move to date" align="end" onClose={() => setPicking(false)}>
                <DatePicker label="Move to date" value={null} onPick={moveTo} />
              </Popover>
            ) : null}
          </span>
        </SelectionBar>
      ) : null}
    </>
  );
}
