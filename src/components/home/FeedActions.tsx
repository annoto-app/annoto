import type { ReactElement } from 'react';
import { AlarmClock, ArrowUpRight } from 'lucide-react';
import { Check } from '../../lib/icons/ui';
import { IconButton } from '../ui/IconButton';
import type { FeedItem } from '../../lib/feed/types';
import { sourceLabel } from '../../lib/feed/syncLabel';
import { LOCAL_SOURCE } from '../../lib/home/promises';
import type { MuteScope } from '../../lib/feed/mutes';
import { addDays } from '../../lib/date/day';
import { DayItems, RowMenu } from './RowMenu';

/** What opening the item's thread is, in words. */
function replyLabel(item: FeedItem): string {
  if (item.source === LOCAL_SOURCE) return 'Open the note';
  const verb = item.data.kind === 'owed' ? 'Follow up' : item.data.kind === 'ask' ? 'Reply' : 'Open';
  return `${verb} in ${sourceLabel(item.source)}`;
}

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
  const source = sourceLabel(item.source);
  const reply = replyLabel(item);
  // Muting a person is for an AI's sources; the person's own notes have no one to tune out.
  const first = item.who && item.source !== LOCAL_SOURCE ? item.who.split(' ')[0] : null;

  return (
    <div className="home-actions">
      {onReply ? (
        <IconButton size="sm" label={reply} shortcut="R" onClick={onReply}><ArrowUpRight /></IconButton>
      ) : <span className="home-actions__gap" aria-hidden="true" />}
      <IconButton size="sm" label="Snooze until tomorrow" shortcut="S" onClick={onSnooze}><AlarmClock /></IconButton>
      <IconButton size="sm" label="Done" shortcut="E" onClick={onDone}><Check /></IconButton>
      <RowMenu label={`Plan: ${item.title}`}>
        <button type="button" className="home-menu__item" onClick={onToday}>Today<span className="home-menu__hint">in today's note<span className="home-menu__key"> · T</span></span></button>
        <DayItems today={today} initial={item.due ?? addDays(today, 1)} onPick={onSchedule} />
        <hr className="home-menu__sep" />
        {onReply ? <button type="button" className="home-menu__item" onClick={onReply}>{reply} ↗</button> : null}
        <button type="button" className="home-menu__item" onClick={onSnooze}>Snooze<span className="home-menu__hint">until tomorrow<span className="home-menu__key"> · S</span></span></button>
        <button type="button" className="home-menu__item" onClick={onDone}>Done</button>
        {item.who ? (
          <>
            <hr className="home-menu__sep" />
            <button type="button" className="home-menu__item" onClick={() => onMute('similar')}>Not relevant<span className="home-menu__hint">and similar<span className="home-menu__key"> · N</span></span></button>
            {first ? (
              <button type="button" className="home-menu__item" onClick={() => onMute('person')}>Mute {first} in {source}</button>
            ) : null}
          </>
        ) : null}
      </RowMenu>
    </div>
  );
}
