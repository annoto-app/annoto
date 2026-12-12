import type { ReactElement } from 'react';
import { isoWeek } from '../../lib/date/day';
import { emptyDay, joiner, type SummaryPart } from '../../lib/home/summary';

const WEEKDAY = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' });
const MONTH_DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }); // same 'Nov 27' as the Day view and due chips
const HINT: Record<SummaryPart['opens'], string> = { day: "Open today's note", waiting: 'Go to Waiting on you' };

interface Props {
  today: string;
  parts: SummaryPart[];
  /** False where calendars are not read (the web app): an empty day then says nothing about meetings. */
  calendars: boolean;
  /** The project most behind, e.g. "Orion Pro 8 overdue"; `onOpen` null when it is not an Annoto object. */
  alert: { text: string; onOpen: (() => void) | null } | null;
  /** On a Friday this week's review, on a Monday last week's (lib/review/week reviewableWeek); null on other days. */
  review: { text: string; onOpen: () => void } | null;
  onOpen(to: SummaryPart['opens']): void;
  /** Opens today in the Calendar's Day view, with the to-dos to plan beside it. */
  onPlan?: () => void;
}

/** Top of the Home: "Monday Oct 19 · week 43", then the day in one sentence whose parts lead to where they are listed. */
export function BriefingHeader({ today, parts, calendars, alert, review, onOpen, onPlan }: Props): ReactElement {
  const date = new Date(`${today}T00:00:00Z`);
  return (
    <header className="home-head">
      <div className="home-head__line">
        <h1 className="home-date">{WEEKDAY.format(date)} <span className="home-date__d">{MONTH_DAY.format(date)}</span></h1>
        <span className="home-eyebrow">week {isoWeek(today)}</span>
        {review && <button type="button" className="home-textlink home-review" onClick={review.onOpen}>{review.text}</button>}
        {onPlan && <button type="button" className="home-textlink home-review" data-tooltip="Put today's to-dos on its hours, beside your meetings" aria-description="Put today's to-dos on its hours, beside your meetings" onClick={onPlan}>Plan the day</button>}
      </div>
      <p className="home-summary">
        {parts.length === 0 ? emptyDay(calendars) : (
          <>
            {parts.map((part, i) => (
              <span key={part.text}>
                {joiner(i, parts.length)}
                <button type="button" className="home-textlink" data-tooltip={HINT[part.opens]} aria-description={HINT[part.opens]} onClick={() => onOpen(part.opens)}>{part.text}</button>
              </span>
            ))}
            .
          </>
        )}
        {alert ? (
          <>
            {' · '}
            {alert.onOpen
              ? <button type="button" className="home-textlink home-summary__alert" data-tooltip="Open the project" aria-description="Open the project" onClick={alert.onOpen}>{alert.text}</button>
              : <span className="home-summary__alert">{alert.text}</span>}
          </>
        ) : null}
      </p>
    </header>
  );
}
