import type { ReactElement } from 'react';
import { useFeedSelector } from '../../stores/FeedContext';
import { todayIso } from '../../lib/date/day';
import { waitingRows } from '../../lib/home/waiting';
import type { Openers } from './reply';
import { Person } from './PersonRow';
import { useNow } from './useNow';

const TICK_MS = 60_000;

/**
 * "Waiting on others": what people owe the person (a reply, a file, a decision), one row per person, the longest
 * waiting first. From the promises found in their notes and from their AI. Absent when nobody owes them anything.
 */
export function OthersSection(open: Openers): ReactElement | null {
  const items = useFeedSelector((s) => s.items);
  const now = useNow(TICK_MS);
  const rows = waitingRows(items, now, 'owed');
  if (rows.length === 0) return null;
  const today = todayIso();
  return (
    <section className="home-sec" aria-labelledby="home-others">
      <div className="home-sec__h">
        <h2 id="home-others" className="home-sec__title" tabIndex={-1}>
          Waiting on others<span className="home-sec__count">{rows.length}</span>
        </h2>
      </div>
      <ul className="home-list home-people">
        {rows.map((row) => <Person key={row.key} row={row} items={items} today={today} now={now} open={open} />)}
      </ul>
    </section>
  );
}
