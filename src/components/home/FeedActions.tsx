import { useEffect, useRef, useState, type ReactElement } from 'react';
import { AlarmClock, ArrowUpRight } from 'lucide-react';
import { Check, MoreHorizontal } from '../../lib/icons/ui';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import type { FeedItem } from '../../lib/feed/types';
import { sourceLabel } from '../../lib/feed/syncLabel';
import { addDays, shortDate } from '../../lib/date/day';

interface Props {
  item: FeedItem;
  today: string;
  /** A todo in today's note, with the ask's history. */
  onToday(): void;
  /** The same todo, dated. */
  onSchedule(dateIso: string): void;
  onDone(): void;
  /** Out of sight until tomorrow morning; no to-do. */
  onSnooze(): void;
  /** Opens the thread in its app; null when the AI gave no link. */
  onReply: (() => void) | null;
}

/**
 * What the person can do with an ask (LifeOS actions, B): Reply, Snooze and Done always at the end of
 * the row, in their own slot so they cover nothing; ⋯ plans it for today or a later day.
 */
export function FeedActions({ item, today, onToday, onSchedule, onDone, onSnooze, onReply }: Props): ReactElement {
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState(item.due ?? addDays(today, 1));
  const wrap = useRef<HTMLDivElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const source = sourceLabel(item.source);
  const later: [string, string][] = [['Tomorrow', addDays(today, 1)], ['Next week', addDays(today, 7)]];

  const close = (refocus: boolean) => {
    setOpen(false);
    setPicking(false);
    if (refocus) more.current?.focus();
  };

  // A click anywhere else closes the menu.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) close(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  return (
    <div ref={wrap} className="home-actions" onKeyDown={(e) => { if (open && e.key === 'Escape') close(true); }}>
      {onReply ? (
        <IconButton size="sm" label={`Reply in ${source}`} title={`Reply in ${source} (R)`} onClick={onReply}><ArrowUpRight /></IconButton>
      ) : <span className="home-actions__gap" aria-hidden="true" />}
      <IconButton size="sm" label="Snooze until tomorrow" title="Snooze until tomorrow (S)" onClick={onSnooze}><AlarmClock /></IconButton>
      <IconButton size="sm" label="Done" title="Done (E)" onClick={onDone}><Check /></IconButton>
      <IconButton ref={more} size="sm" label="More actions" aria-expanded={open} onClick={() => (open ? close(false) : setOpen(true))}>
        <MoreHorizontal />
      </IconButton>
      {open ? (
        <div className="home-menu" role="group" aria-label={`Plan: ${item.title}`}>
          <button type="button" className="home-menu__item" onClick={onToday}>Today<span className="home-menu__hint">in today's note · T</span></button>
          {later.map(([label, date]) => (
            <button key={label} type="button" className="home-menu__item" onClick={() => onSchedule(date)}>
              {label}<span className="home-menu__hint">{shortDate(date)}</span>
            </button>
          ))}
          <button type="button" className="home-menu__item" aria-expanded={picking} onClick={() => setPicking((p) => !p)}>Pick a date…</button>
          {picking ? (
            <div className="home-menu__pick">
              <input className="home-menu__date" type="date" aria-label="Pick a date" value={picked} onChange={(e) => setPicked(e.target.value)} />
              <Button variant="primary" size="sm" disabled={!picked} onClick={() => onSchedule(picked)}>Add</Button>
            </div>
          ) : null}
          <hr className="home-menu__sep" />
          {onReply ? <button type="button" className="home-menu__item" onClick={onReply}>Reply in {source} ↗</button> : null}
          <button type="button" className="home-menu__item" onClick={onSnooze}>Snooze<span className="home-menu__hint">until tomorrow · S</span></button>
          <button type="button" className="home-menu__item" onClick={onDone}>Done</button>
        </div>
      ) : null}
    </div>
  );
}
