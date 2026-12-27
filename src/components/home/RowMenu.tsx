import { useEffect, useRef, useState, type MouseEvent, type ReactElement, type ReactNode } from 'react';
import { MoreHorizontal } from '../../lib/icons/ui';
import { addDays, shortDate } from '../../lib/date/day';
import { DatePicker } from '../ui/DatePicker';
import { IconButton } from '../ui/IconButton';

/** A Home row's ⋯: a choice, a click anywhere else or Escape closes it. */
export function RowMenu({ label, children }: { label: string; children: ReactNode }): ReactElement {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null);
  const more = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: globalThis.MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  // A choice closes it; a button that only opens more of the menu (aria-expanded) does not.
  const onChoice = (e: MouseEvent<HTMLElement>) => {
    const button = (e.target as HTMLElement).closest('button');
    // The calendar's month arrows move through it, they choose nothing.
    if (button && !button.hasAttribute('aria-expanded') && !button.closest('.an-date__month')) setOpen(false);
  };

  return (
    <span
      ref={wrap}
      className="home-more-menu"
      onKeyDown={(e) => {
        if (!open || e.key !== 'Escape') return;
        setOpen(false);
        more.current?.focus();
      }}
    >
      <IconButton ref={more} size="sm" label="More actions" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <MoreHorizontal />
      </IconButton>
      {open ? <div className="home-menu" role="group" aria-label={label} onClick={onChoice}>{children}</div> : null}
    </span>
  );
}

interface DayItemsProps {
  today: string;
  /** The day Pick a date… starts on. */
  initial: string;
  onPick(dateIso: string): void;
}

/** The menu's days: Tomorrow, Next week, or one typed or picked. */
export function DayItems({ today, initial, onPick }: DayItemsProps): ReactElement {
  const [picking, setPicking] = useState(false);
  const later: [string, string][] = [['Tomorrow', addDays(today, 1)], ['Next week', addDays(today, 7)]];
  return (
    <>
      {later.map(([label, date]) => (
        <button key={label} type="button" className="home-menu__item" onClick={() => onPick(date)}>
          {label}<span className="home-menu__hint">{shortDate(date)}</span>
        </button>
      ))}
      <button type="button" className="home-menu__item" aria-expanded={picking} onClick={() => setPicking((p) => !p)}>Pick a date…</button>
      {/* The month makes the menu tall: the page moves so all of it can be reached. */}
      {picking ? (
        <div className="home-menu__pick" ref={(el) => el?.scrollIntoView?.({ block: 'nearest' })}>
          <DatePicker label="Pick a date" value={initial} onPick={onPick} />
        </div>
      ) : null}
    </>
  );
}
