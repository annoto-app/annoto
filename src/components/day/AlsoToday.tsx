import type { ReactElement } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { DsIcon } from '../../lib/icons/DsIcon';
import { describeRule, parseRule } from '../../lib/tasks/repeat';
import { localFlag } from '../../lib/localFlag';
import { objectLabel } from '../../lib/objectLabel';
import type { DayLine } from '../../lib/tasks/dayLines';
import { formatTime } from '../../lib/tasks/time';
import type { TaskItem } from '../../lib/tasks/types';
import type { DatedLine } from '../../lib/editor/doc';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useNav } from '../../stores/NavContext';
import { IconButton } from '../ui/IconButton';
import { DayFold, DayRow } from './DayRows';
import { LateRows, TodoRow } from './LateRows';

const REPEAT_ICON_PX = 12;

interface Props {
  today: string;
  /** To-dos of other notes planned for today. */
  planned: TaskItem[];
  /** Plain lines of other notes dated today. */
  dated: (DatedLine & { objectId: string; sourceTitle: string })[];
  /** The few overdue ones in sight today. */
  lines: DayLine[];
  /** How many are overdue in all. */
  total: number;
  /** Just ticked, on their way out. */
  leaving: ReadonlySet<string>;
  onTick(taskId: string): void;
  /** Not today: out of sight until tomorrow. */
  onAway(taskId: string): void;
}

/** Overdue is one line until it is opened; this device remembers. */
const overdueOpen = localFlag('annoto.day.overdueOpen', false);

/**
 * The to-dos of other notes at the top of today's note: what is planned for today, then Overdue, one line that opens on
 * at most three, each with how late it is, and the way to the rest. Smaller than the note's own words, so the two are not
 * read as one. They are the same to-dos, not copies, so nothing is written in the note.
 */
export function AlsoToday({ today, planned, dated, lines, total, leaving, onTick, onAway }: Props): ReactElement | null {
  const dailyTypeId = useWorkspaceSelector((s) => s.dailyNoteTypeId);
  const { openTarget } = useNav();
  const isOpen = overdueOpen.use();
  const isPlanned = planned.length + dated.length > 0;
  if (!isPlanned && total === 0) return null;

  const promote = (t: TaskItem) => (
    <IconButton size="sm" label="Promote to task" aria-description={t.text} onClick={() => document.dispatchEvent(new CustomEvent('annoto:promote-todo', { detail: { taskId: t.taskId } }))}><ArrowUpRight /></IconButton>
  );
  const repeats = (t: TaskItem) => {
    const rule = parseRule(t.repeat);
    return rule ? <span data-tooltip={describeRule(rule)}><DsIcon name="Repeat" size={REPEAT_ICON_PX} role="img" aria-label={describeRule(rule)} /></span> : null;
  };

  return (
    <div className="also">
      {isPlanned ? (
        <section aria-label="Planned for today">
          <h2 className="also-h">Planned for today</h2>
          <ul className="also-list">
            {planned.map((t) => <TodoRow key={t.taskId} task={t} leaving={leaving} onTick={onTick} tools={promote(t)} about={<>
              {t.sourceTypeId === dailyTypeId ? null : <span>{objectLabel(t.sourceTitle)}</span>}
              {t.time ? <span>{formatTime(t.time)}</span> : null}
              {repeats(t)}
            </>} />)}
            {dated.map((l, i) => <DayRow key={`${l.objectId}:${i}`} box={<span className="app-carry__dot" aria-hidden="true" />} text={l.text || 'Untitled'}
              about={objectLabel(l.sourceTitle)} onOpen={() => openTarget({ kind: 'object', objectId: l.objectId })} />)}
          </ul>
        </section>
      ) : null}
      {total > 0 ? (
        <DayFold
          label="Overdue"
          count={total}
          className="also-late"
          open={isOpen}
          onToggle={() => overdueOpen.set(!isOpen)}
          end={total > lines.length ? <button type="button" className="home-link" onClick={() => openTarget({ kind: 'tasks' })}>See all</button> : null}
        >
          {lines.length > 0 ? <LateRows today={today} lines={lines} leaving={leaving} onTick={onTick} onAway={onAway} /> : null}
        </DayFold>
      ) : null}
    </div>
  );
}
