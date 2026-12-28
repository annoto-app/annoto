import { useEffect, useState, type KeyboardEvent, type ReactElement } from 'react';
import { isPhone } from '../../hooks/usePhone';
import { ChevronLeft, ChevronRight } from '../../lib/icons/ui';
import { monthGrid } from '../../lib/date/calendar';
import { addDays, addMonths, formatDayLong } from '../../lib/date/day';
import { useFirstWeekday } from '../../lib/date/firstWeekday';
import { parseNaturalDate } from '../../lib/tasks/dates';
import { useToday } from '../../hooks/useToday';
import { Button } from './Button';
import { IconButton } from './IconButton';
import { Input } from './Input';

interface DatePickerProps {
  /** The field's name to screen readers. */
  label: string;
  /** The day it has now, YYYY-MM-DD. */
  value: string | null;
  onPick: (date: string) => void;
  /** Offers to take the date off. */
  onClear?: () => void;
  /** Told the day being tried (typed, moved to, pointed at) before it is picked; null when it is the one it has. */
  onShow?: (day: string | null) => void;
}

const WEEK = 7;
const INITIAL = new Intl.DateTimeFormat('en-US', { weekday: 'narrow', timeZone: 'UTC' });
const MONTH = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const QUICK = ['Today', 'Tomorrow', 'Next week'];

/**
 * A day, typed or picked, in a Popover: the words the `!` menu takes ("friday", "in 3 weeks", "dec 12"), read back as
 * the day they mean, over a small month. With nothing typed the arrows move through the days, and ↵ picks.
 */
export function DatePicker({ label, value, onPick, onClear, onShow }: DatePickerProps): ReactElement {
  const today = useToday();
  const [text, setText] = useState('');
  const [cursor, setCursor] = useState(value ?? today);
  const typed = text.trim() ? parseNaturalDate(text, today) : null;
  const unread = text.trim() !== '' && !typed;
  const day = typed?.date ?? cursor;
  const [pointed, setPointed] = useState<string | null>(null);
  const tried = pointed ?? (unread ? null : day);
  useEffect(() => { onShow?.(tried === value ? null : tried); }, [tried, value, onShow]);
  const [year, month] = day.split('-').map(Number);
  const inMonth = (iso: string) => Number(iso.split('-')[1]) === month;
  const weeks = monthGrid(year, month, useFirstWeekday());

  const go = (to: string) => { setText(''); setCursor(to); };
  function onKeyDown(e: KeyboardEvent<HTMLInputElement>): void {
    if (e.key === 'Enter') { if (!unread) onPick(day); }
    else if (e.key === 'ArrowUp') go(addDays(day, -WEEK));
    else if (e.key === 'ArrowDown') go(addDays(day, WEEK));
    else if (e.key === 'PageUp') go(addMonths(day, -1));
    else if (e.key === 'PageDown') go(addMonths(day, 1));
    // With words in the field, ← and → are for the caret.
    else if (text === '' && e.key === 'ArrowLeft') go(addDays(day, -1));
    else if (text === '' && e.key === 'ArrowRight') go(addDays(day, 1));
    else return;
    e.preventDefault();
  }

  return (
    <div className="an-date">
      <Input size="sm" autoFocus={!isPhone()} aria-label={label} placeholder="friday, in 3 weeks, dec 12…" value={text}
        aria-invalid={unread || undefined} onChange={(e) => setText(e.target.value)} onKeyDown={onKeyDown} />
      <p className="an-date__is" aria-live="polite">{unread ? 'Not a date Annoto knows' : formatDayLong(day)}</p>
      <div className="an-date__month">
        <span>{MONTH.format(new Date(`${day}T00:00:00Z`))}</span>
        <IconButton size="sm" label="Previous month" onClick={() => go(addMonths(day, -1))}><ChevronLeft size={14} /></IconButton>
        <IconButton size="sm" label="Next month" onClick={() => go(addMonths(day, 1))}><ChevronRight size={14} /></IconButton>
      </div>
      <div className="an-date__grid">
        {weeks[0].map((iso) => <span key={iso} className="an-date__dow" aria-hidden="true">{INITIAL.format(new Date(`${iso}T00:00:00Z`))}</span>)}
        {weeks.flat().map((iso) => (
          <button key={iso} type="button" tabIndex={-1} aria-label={formatDayLong(iso)} aria-pressed={iso === value}
            className={['an-date__day', inMonth(iso) ? '' : 'is-out', iso === today ? 'is-today' : '', iso === day && !unread ? 'is-on' : ''].filter(Boolean).join(' ')}
            onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(iso)}
            onMouseEnter={() => setPointed(iso)} onMouseLeave={() => setPointed(null)}>
            {Number(iso.slice(8))}
          </button>
        ))}
      </div>
      <div className="an-date__quick">
        {QUICK.map((words) => {
          const pick = parseNaturalDate(words, today);
          return pick ? <Button key={words} variant="ghost" size="sm" onClick={() => onPick(pick.date)}>{words}</Button> : null;
        })}
        {onClear && value ? <Button className="an-date__clear" variant="ghost" size="sm" onClick={onClear}>Clear</Button> : null}
      </div>
    </div>
  );
}
