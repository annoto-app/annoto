import { useRef, useState, type ReactElement, type ReactNode } from 'react';
import { DatePicker } from './DatePicker';
import { DueBadge } from './DueBadge';
import { Popover } from './Popover';

interface DateButtonProps {
  /** The day it has now. */
  value: string | null;
  /** Which row's date: the same after the row moves, so the focus can find it again. */
  id: string;
  /** Whose date it is, to screen readers. */
  about: string;
  onPick: (date: string) => Promise<void>;
  /** Offers to take the date off. */
  onClear?: () => Promise<void>;
  /** Its name when there is no date to read it from. */
  label?: string;
  /** What it reads: `trying` is the day being typed or pointed at, null the rest of the time. */
  children: (trying: string | null) => ReactNode;
}

const BUTTONS = '.date-btn';

/** The row left its place (another section, out of the filter): the focus goes to it where it is now, or to the row
 *  that took its place, never off the page. */
function handOn(id: string, at: number): void {
  if (document.activeElement && document.activeElement !== document.body) return;
  const left = [...document.querySelectorAll<HTMLElement>(BUTTONS)];
  (left.find((b) => b.dataset.date === id) ?? left[Math.min(at, left.length - 1)])?.focus();
}

/** A date changed where it is read: the words are a button, the picker opens by it and the words follow it. */
export function DateButton({ value, id, about, onPick, onClear, label, children }: DateButtonProps): ReactElement {
  const [open, setOpen] = useState(false);
  const [trying, setTrying] = useState<string | null>(null);
  const button = useRef<HTMLButtonElement>(null);

  const close = (refocus: boolean) => {
    setOpen(false);
    setTrying(null);
    if (refocus) button.current?.focus();
  };

  async function pick(date: string): Promise<void> {
    // The day it reads already: nothing to write (a daily note's to-do would take the note's day as its own).
    if (date === value) { close(true); return; }
    const at = [...document.querySelectorAll(BUTTONS)].indexOf(button.current!);
    button.current?.focus();
    setOpen(false);
    setTrying(date); // held until the row has the day, so the old words don't flash back
    await onPick(date);
    setTrying(null);
    requestAnimationFrame(() => handOn(id, at));
  }

  return (
    <span className="date-wrap" data-popover-root="">
      <button ref={button} type="button" className="date-btn" data-date={id} data-trying={trying ? '' : undefined}
        aria-label={label} aria-haspopup="dialog" aria-expanded={open} aria-description={`Change the date of ${about}`}
        // The row's own click and drag are not the date's.
        onClick={(e) => { e.stopPropagation(); if (open) close(true); else setOpen(true); }}>
        {children(trying)}
      </button>
      {open ? (
        <Popover label={`Due date of ${about}`} onClose={close}>
          <DatePicker label="Due date" value={value} onPick={(date) => void pick(date)} onShow={setTrying}
            onClear={onClear ? () => { close(true); void onClear(); } : undefined} />
        </Popover>
      ) : null}
    </span>
  );
}

/** The due chip, as a button when there is a way to move it; done and read-only ones stay words. */
export function DueButton({ due, today, done = false, repeat, time, id, about, onPick }: Parameters<typeof DueBadge>[0] & {
  id: string;
  about: string;
  onPick?: (date: string) => Promise<void>;
}): ReactElement | null {
  if (!due) return null;
  const badge = (day: string) => <DueBadge due={day} today={today} done={done} repeat={repeat} time={time} />;
  if (done || !onPick) return badge(due);
  return <DateButton value={due} id={id} about={about} onPick={onPick}>{(trying) => badge(trying ?? due)}</DateButton>;
}
