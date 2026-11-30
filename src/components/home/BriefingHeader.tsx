import type { ReactElement } from 'react';
import { isoWeek } from '../../lib/date/day';

const WEEKDAY = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' });
const MONTH_DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }); // same 'Nov 27' as the Day view and due chips

interface Props {
  today: string;
  summary: string;
  /** The project most behind, e.g. "Orion Pro 8 overdue"; null when none is. */
  alert: string | null;
}

/** Top of the Home: "Monday Oct 19 · week 43", then the day in one sentence. */
export function BriefingHeader({ today, summary, alert }: Props): ReactElement {
  const date = new Date(`${today}T00:00:00Z`);
  return (
    <header className="home-head">
      <div className="home-head__line">
        <h1 className="home-date">{WEEKDAY.format(date)} <span className="home-date__d">{MONTH_DAY.format(date)}</span></h1>
        <span className="home-eyebrow">week {isoWeek(today)}</span>
      </div>
      <p className="home-summary">
        <span>{summary}</span>
        {alert ? <> · <span className="home-summary__alert">{alert}</span></> : null}
      </p>
    </header>
  );
}
