import { useEffect, useRef, useState, type ReactElement } from 'react';
import { AlarmClock, ArrowUpRight } from 'lucide-react';
import { Check, MoreHorizontal } from '../../lib/icons/ui';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { IconButton } from '../ui/IconButton';
import type { FeedItem } from '../../lib/feed/types';
import { sourceLabel } from '../../lib/feed/syncLabel';
import { LOCAL_SOURCE } from '../../lib/home/promises';
import type { MuteScope } from '../../lib/feed/mutes';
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
  /** Opens the thread in its app, or the note a promise came from; null when there is neither. */
  onReply: (() => void) | null;
  /** Not relevant (lib/feed/mutes): `similar` hides this and the same person's rows about the same thing; `person`
   *  everything from them in this source. */
  onMute(scope: MuteScope): void;
}

/**
 * What the person can do with an ask (LifeOS actions, B): Reply, Snooze and Done always at the end of
 * the row, in their own slot so they cover nothing; ⋯ plans it for today or a later day, or marks it Not relevant.
 */
export function FeedActions({ item, today, onToday, onSchedule, onDone, onSnooze, onReply, onMute }: Props): ReactElement {
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState(item.due ?? addDays(today, 1));
  const wrap = useRef<HTMLDivElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const source = sourceLabel(item.source);
  const reply = item.source === LOCAL_SOURCE ? 'Open the note' : item.data.kind === 'owed' ? `Follow up in ${source}` : `Reply in ${source}`;
  // Muting a person is for an AI's sources; the person's own notes have no one to tune out.
  const first = item.who && item.source !== LOCAL_SOURCE ? item.who.split(' ')[0] : null;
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
        <IconButton size="sm" label={reply} shortcut="R" onClick={onReply}><ArrowUpRight /></IconButton>
      ) : <span className="home-actions__gap" aria-hidden="true" />}
      <IconButton size="sm" label="Snooze until tomorrow" shortcut="S" onClick={onSnooze}><AlarmClock /></IconButton>
      <IconButton size="sm" label="Done" shortcut="E" onClick={onDone}><Check /></IconButton>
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
              <Input size="sm" type="date" aria-label="Pick a date" value={picked} onChange={(e) => setPicked(e.target.value)} />
              <Button variant="primary" size="sm" disabled={!picked} onClick={() => onSchedule(picked)}>Add</Button>
            </div>
          ) : null}
          <hr className="home-menu__sep" />
          {onReply ? <button type="button" className="home-menu__item" onClick={onReply}>{reply} ↗</button> : null}
          <button type="button" className="home-menu__item" onClick={onSnooze}>Snooze<span className="home-menu__hint">until tomorrow · S</span></button>
          <button type="button" className="home-menu__item" onClick={onDone}>Done</button>
          {item.who ? (
            <>
              <hr className="home-menu__sep" />
              <button type="button" className="home-menu__item" onClick={() => onMute('similar')}>Not relevant<span className="home-menu__hint">and similar · N</span></button>
              {first ? (
                <button type="button" className="home-menu__item" onClick={() => onMute('person')}>Mute {first} in {source}</button>
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
