import { useState, type ReactElement } from 'react';
import { useFeedSelector } from '../../stores/FeedContext';
import { todayIso } from '../../lib/date/day';
import { fewOf } from '../../lib/home/few';
import { waitingRows } from '../../lib/home/waiting';
import type { Openers } from './reply';
import { FoldSection } from './FoldSection';
import { People } from './People';
import { useNow } from './useNow';

const PEOPLE_CAP = 3;
const TICK_MS = 60_000;

/**
 * "Waiting on others": what people owe the person (a reply, a file, a decision), one row per person, the longest
 * waiting first. From the promises found in their notes and from their AI. Last on the page, a few at a time: absent
 * when nobody owes them anything.
 */
export function OthersSection(open: Openers): ReactElement | null {
  const items = useFeedSelector((s) => s.items);
  const now = useNow(TICK_MS);
  const [all, setAll] = useState(false);
  const rows = waitingRows(items, now, 'owed');
  if (rows.length === 0) return null;
  const today = todayIso();
  const shown = all ? rows : fewOf(rows, PEOPLE_CAP);
  return (
    <FoldSection id="others" title="Waiting on others" count={rows.length} order={shown.map((r) => r.key).join()}>
      <People list="others" rows={rows} shown={shown} items={items} today={today} now={now} open={open} />
      {shown.length < rows.length ? <button type="button" className="home-more" onClick={() => setAll(true)}>+{rows.length - shown.length} more people</button> : null}
    </FoldSection>
  );
}
