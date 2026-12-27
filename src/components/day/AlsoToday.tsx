import type { ReactElement, ReactNode } from 'react';
import { ArrowUpRight, Sun, X } from 'lucide-react';
import { DsIcon } from '../../lib/icons/DsIcon';
import { describeRule, parseRule } from '../../lib/tasks/repeat';
import { objectLabel } from '../../lib/objectLabel';
import type { DayLine } from '../../lib/tasks/dayLines';
import { lateText } from '../../lib/tasks/late';
import { formatTime } from '../../lib/tasks/time';
import { underTopic } from '../../lib/tasks/topics';
import type { TaskItem } from '../../lib/tasks/types';
import type { DatedLine } from '../../lib/editor/doc';
import { useWorkspaceSelector, useWorkspaceStoreApi } from '../../stores/WorkspaceContext';
import { useNav } from '../../stores/NavContext';
import { useTodoActions } from '../calendar/useTodoActions';
import { keepRowFocus } from '../home/rowFocus';
import { undoToast } from '../home/undoToast';
import { IconButton } from '../ui/IconButton';
import { TriCheckbox } from '../ui/TriCheckbox';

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

function Row({ box, text, about, done, leaving, tools, meta, onOpen }: { box: ReactElement; text: string; /** What it is about, right after it. */ about?: string; done?: boolean; leaving?: boolean; tools?: ReactNode; meta?: ReactNode; onOpen(): void }): ReactElement {
  return (
    <li className={leaving ? 'also-row app-carry--leave' : 'also-row'}>
      {box}
      <div className="also-row__body">
        <button type="button" data-home-row="" className={`also-row__text app-todo-text${done ? ' done' : ''}`} onClick={onOpen}>{leaving ? <span>{text}</span> : text}</button>
        {about ? <span className="also-row__about">{about}</span> : null}
        {tools ? <span className="also-row__tools">{tools}</span> : null}
        {meta ? <span className="also-row__meta">{meta}</span> : null}
      </div>
    </li>
  );
}

/**
 * The to-dos of other notes at the top of today's note, drawn as its own: what is planned for today, then Overdue, at
 * most three with how late each is, how many there are in all and the way to the rest. They are the same to-dos, not
 * copies, so nothing is written in the note.
 */
export function AlsoToday({ today, planned, dated, lines, total, leaving, onTick, onAway }: Props): ReactElement | null {
  const tasks = useWorkspaceSelector((s) => s.tasks);
  const objects = useWorkspaceSelector((s) => s.objects);
  const dailyTypeId = useWorkspaceSelector((s) => s.dailyNoteTypeId);
  const ws = useWorkspaceStoreApi();
  const { open } = useTodoActions();
  const { openTarget } = useNav();
  const isPlanned = planned.length + dated.length > 0;
  if (!isPlanned && total === 0) return null;

  const doToday = (t: TaskItem) => keepRowFocus(async () => {
    const { back } = await ws.getState().editTasks([{ taskId: t.taskId, date: today }]);
    // Empty: the change failed, and the workspace says why.
    if (back.length > 0) undoToast(`${t.text} · moved to today`, () => void ws.getState().editTasks(back));
  });
  const titleOf = (id: string) => objectLabel(objects.find((o) => o.id === id)?.title ?? '');
  const row = (t: TaskItem, meta: ReactNode, tools?: ReactNode, topic = '') => {
    const state = tasks.find((x) => x.taskId === t.taskId)?.state ?? t.state;
    const text = underTopic(t.text, topic) || 'Untitled';
    return <Row key={t.taskId} box={<TriCheckbox state={state} ariaLabel={text} onCycle={() => onTick(t.taskId)} />} text={text} about={topic}
      done={state === 'done'} leaving={state === 'done' && leaving.has(t.taskId)} tools={tools} meta={meta} onOpen={() => open(t)} />;
  };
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
            {planned.map((t) => row(t, <>
              {t.sourceTypeId === dailyTypeId ? null : <b>{objectLabel(t.sourceTitle)}</b>}
              {t.time ? <span>{formatTime(t.time)}</span> : null}
              {repeats(t)}
            </>, promote(t)))}
            {dated.map((l, i) => <Row key={`${l.objectId}:${i}`} box={<span className="app-carry__dot" aria-hidden="true" />} text={l.text || 'Untitled'}
              meta={<b>{objectLabel(l.sourceTitle)}</b>} onOpen={() => openTarget({ kind: 'object', objectId: l.objectId })} />)}
          </ul>
        </section>
      ) : null}
      {total > 0 ? (
        <section aria-label="Overdue">
          <h2 className="also-h also-h--late">Overdue<span className="also-h__n">{total}</span>
            {total > lines.length ? <button type="button" className="home-link" onClick={() => openTarget({ kind: 'tasks' })}>See all</button> : null}
          </h2>
          <ul className="also-list">
            {lines.map(({ task: t, topicId }) => {
              const topic = topicId === null || (topicId === t.objectId && t.kind === 'object') ? '' : titleOf(topicId);
              return row(t, <span className="late">{lateText(t.date!, today)}</span>, <>
                <IconButton size="sm" label="Do it today" aria-description={t.text} onClick={() => void doToday(t)}><Sun /></IconButton>
                <IconButton size="sm" label="Not today" aria-description={t.text} onClick={() => void keepRowFocus(async () => onAway(t.taskId))}><X /></IconButton>
              </>, topic);
            })}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
