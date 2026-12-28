import { useEffect, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import { CalendarSearch } from 'lucide-react';
import { useNav } from '../../stores/NavContext';
import { addDays, firstOfWeek, todayIso } from '../../lib/date/day';
import { useFirstWeekday } from '../../lib/date/firstWeekday';
import { weekOf, weekSentence, weekTitle } from '../../lib/review/week';
import { isTyping } from '../../lib/keymap/isTyping';
import { CalendarDays, ChevronLeft, ChevronRight } from '../../lib/icons/ui';
import { ViewShell } from '../shell/ViewShell';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { DatePicker } from '../ui/DatePicker';
import { Popover } from '../ui/Popover';
import { EmptyState } from '../ui/EmptyState';
import { useWeekReview, type WeekReview } from './useWeekReview';
import { MeetingsSection, NotesSection, PeopleSection, TasksSection } from './WeekSections';
import { WeekRecap } from './WeekRecap';
import { useWeekRecap } from './useWeekRecap';
import { KeepWeekNote } from './KeepWeekNote';
import { WeekPromises } from './WeekPromises';

const WEEK = 7;

const sentence = (r: WeekReview): string => weekSentence({
  done: r.tasks.done.length, overdue: r.tasks.overdue.length, meetings: r.meetings.length, people: r.people.length, created: r.notes.created.length,
});

/** Nothing dated, met or written: one empty state stands in for four empty sections. */
const isQuiet = (r: WeekReview): boolean =>
  !r.tasks.done.length && !r.tasks.overdue.length && !r.tasks.open.length && !r.meetings.length && !r.people.length && !r.notes.created.length && !r.notes.edited.length;

/** The Weekly review (docs/weekly-review.md): a week's to-dos, meetings, promises, people and notes, read back. */
export function WeekReviewView({ target }: { target: { kind: 'week'; start: string } }): ReactElement {
  const { openTarget } = useNav();
  const first = useFirstWeekday();
  // A start that is not a Monday (typed into a link) shows its week.
  const monday = weekOf(target.start, first);
  const start = firstOfWeek(monday, first);
  const review = useWeekReview(start);
  const recap = useWeekRecap(start);
  const today = todayIso();
  const thisWeek = weekOf(today, first);
  const { week, range } = weekTitle(start);
  const quiet = isQuiet(review);
  const [picking, setPicking] = useState(false);
  const pickButton = useRef<HTMLButtonElement>(null);
  const goWeek = (iso: string) => openTarget({ kind: 'week', start: weekOf(iso, first) });
  const open = { object: (id: string) => openTarget({ kind: 'object', objectId: id }), day: (iso: string) => openTarget({ kind: 'day', date: iso }) };

  // ←/→ step a week, T comes back to this one: the calendar's keys.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') openTarget({ kind: 'week', start: addDays(monday, e.key === 'ArrowLeft' ? -WEEK : WEEK) });
      else if (e.key.toLowerCase() === 't') openTarget({ kind: 'week', start: thisWeek });
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [monday, thisWeek, openTarget]);

  const crumb = (
    <>
      <span className="app-crumb-ic" style={{ '--_s': 'var(--type-red-solid)', '--_b': 'var(--type-red-soft)' } as CSSProperties} aria-hidden="true">
        <CalendarDays />
      </span>
      <span className="app-crumb-cur app-crumb-cur--strong">Weekly review</span>
    </>
  );
  const actions = (
    <>
      <KeepWeekNote start={start} review={review} recap={recap.state} />
      <span className="prop-anchor">
        <IconButton ref={pickButton} label="Go to the week of a day" aria-haspopup="dialog" aria-expanded={picking} onClick={() => setPicking((on) => !on)}><CalendarSearch size={16} /></IconButton>
        {picking && (
          <Popover align="end" label="Go to the week of a day" onClose={(refocus) => { setPicking(false); if (refocus) pickButton.current?.focus(); }}>
            <DatePicker label="Day" value={null} onPick={(iso) => { setPicking(false); goWeek(iso); }} />
          </Popover>
        )}
      </span>
      <Button variant="secondary" size="sm" data-tooltip="This week" data-tooltip-kbd="T" aria-keyshortcuts="T" onClick={() => goWeek(today)}>This week</Button>
      <IconButton label="Previous week" shortcut="←" onClick={() => goWeek(addDays(monday, -WEEK))}><ChevronLeft size={16} /></IconButton>
      <IconButton label="Next week" shortcut="→" onClick={() => goWeek(addDays(monday, WEEK))}><ChevronRight size={16} /></IconButton>
    </>
  );

  return (
    <ViewShell label="Weekly review" name={week} crumb={crumb} actions={actions} doc className="app-view--review">
      <div className="review">
        <header className="review-head">
          <h1 className="review-head__t">{week}<span> {range}</span></h1>
          {quiet ? null : <p className="review-head__sum">{sentence(review)}</p>}
          {quiet ? null : <WeekRecap start={start} range={range} review={review} recap={recap} />}
        </header>
        {quiet ? (
          <EmptyState size="page" icon={<CalendarDays />} title="A quiet week" hint="Nothing was dated, met or written in it."
            action={monday === thisWeek ? null : <Button variant="secondary" size="sm" onClick={() => goWeek(today)}>Go to this week</Button>} />
        ) : (
          <>
            <TasksSection review={review} today={today} open={open} />
            <MeetingsSection review={review} open={open} />
            <WeekPromises start={start} today={today} now={new Date()} openObject={open.object} />
            <PeopleSection review={review} open={open} />
            <NotesSection review={review} open={open} />
          </>
        )}
      </div>
    </ViewShell>
  );
}
