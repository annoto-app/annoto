import type { ReactElement } from 'react';
import { isoWeek } from '../../lib/date/day';
import { useFirstWeekday } from '../../lib/date/firstWeekday';
import { weekOf } from '../../lib/review/week';

const WEEKDAY = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' });
const MONTH_DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }); // same 'Nov 27' as the Day view and due chips

interface Props {
  today: string;
  /** On a Friday this week's review, on a Monday last week's (lib/review/week reviewableWeek); null on other days. */
  review: { text: string; onOpen: () => void } | null;
}

/** Top of the Home: "Monday Oct 19 · week 43". The sections under it carry their own counts. */
export function BriefingHeader({ today, review }: Props): ReactElement {
  const date = new Date(`${today}T00:00:00Z`);
  return (
    <header className="home-head">
      <div className="home-head__line">
        <h1 className="home-date">{WEEKDAY.format(date)} <span className="home-date__d">{MONTH_DAY.format(date)}</span></h1>
        <span className="home-eyebrow">week {isoWeek(weekOf(today, useFirstWeekday()))}</span>
        {review && <button type="button" className="home-textlink home-review" onClick={review.onOpen}>{review.text}</button>}
      </div>
    </header>
  );
}
