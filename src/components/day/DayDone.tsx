import { useMemo, useState, useSyncExternalStore, type ReactElement } from 'react';
import type { FeedItem } from '../../lib/feed/types';
import { doneToday, isEvening, loggedDone } from '../../lib/home/dayEnd';
import { Check } from '../../lib/icons/ui';
import { objectLabel } from '../../lib/objectLabel';
import { useOptionalFeedStore } from '../../stores/FeedContext';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useTodoActions } from '../calendar/useTodoActions';
import { DayFold, DayRow } from './DayRows';

const NONE: readonly FeedItem[] = [];
const never = () => () => {};

interface Props {
  today: string;
  now: Date;
  /** Today's meetings not over yet: the evening waits for the last one. */
  meetingsLeft: number;
}

/** The day's end in its own note: how much got done, wherever it was ticked, on one line that opens on what it was.
 *  Nothing before the evening, and nothing when nothing was: it is a word to close on, not a score. */
export function DayDone({ today, now, meetingsLeft }: Props): ReactElement | null {
  const tasks = useWorkspaceSelector((s) => s.tasks);
  const dailyTypeId = useWorkspaceSelector((s) => s.dailyNoteTypeId);
  const feed = useOptionalFeedStore();
  const closed = useSyncExternalStore(feed?.subscribe ?? never, () => feed?.getState().closed ?? NONE);
  const { open: openTodo } = useTodoActions();
  const [open, setOpen] = useState(false);
  // Ticks are logged as they happen (App.tsx), so a new read of the to-dos is when to look again, as on the Home.
  const { todos, items } = useMemo(() => doneToday(tasks, loggedDone(today), closed, today), [tasks, closed, today]);
  const count = todos.length + items.length;
  if (count === 0 || !isEvening(now, meetingsLeft)) return null;
  return (
    <DayFold label="Done today" count={count} className="day-done" icon={<Check aria-hidden="true" />} open={open} onToggle={() => setOpen((o) => !o)}>
      {[
        ...todos.map((t) => <DayRow key={t.taskId} text={t.text || 'Untitled'} tooltip={t.text} about={t.sourceTypeId === dailyTypeId || t.kind === 'object' ? null : objectLabel(t.sourceTitle)} onOpen={() => openTodo(t)} />),
        ...items.map((i) => <DayRow key={i.id} text={i.title} tooltip={i.title} about={i.who} />),
      ]}
    </DayFold>
  );
}
