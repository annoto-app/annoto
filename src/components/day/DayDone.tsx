import { useMemo, useSyncExternalStore, type ReactElement } from 'react';
import type { FeedItem } from '../../lib/feed/types';
import { doneNames, doneToday, isEvening, loggedDone } from '../../lib/home/dayEnd';
import { Check } from '../../lib/icons/ui';
import { useOptionalFeedStore } from '../../stores/FeedContext';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';

const NONE: readonly FeedItem[] = [];
const never = () => () => {};

interface Props {
  today: string;
  now: Date;
  /** Today's meetings not over yet: the evening waits for the last one. */
  meetingsLeft: number;
}

/** The day's end in its own note: one line with what got done, wherever it was ticked. Nothing before the evening, and
 *  nothing when nothing was: it is a word to close on, not a score. */
export function DayDone({ today, now, meetingsLeft }: Props): ReactElement | null {
  const tasks = useWorkspaceSelector((s) => s.tasks);
  const feed = useOptionalFeedStore();
  const closed = useSyncExternalStore(feed?.subscribe ?? never, () => feed?.getState().closed ?? NONE);
  // Ticks are logged as they happen (App.tsx), so a new read of the to-dos is when to look again, as on the Home.
  const names = useMemo(() => doneNames(doneToday(tasks, loggedDone(today), closed, today)), [tasks, closed, today]);
  if (names.length === 0 || !isEvening(now, meetingsLeft)) return null;
  const list = names.join(', ');
  return (
    <p className="day-done" data-tooltip={list}>
      <Check aria-hidden="true" />
      <b>{names.length} done today</b>
      <span>{list}</span>
    </p>
  );
}
