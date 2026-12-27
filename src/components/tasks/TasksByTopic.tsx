import { useState, type ReactElement, type ReactNode } from 'react';
import { CalendarDays, ChevronRight, Sparkles } from 'lucide-react';
import type { Row } from '../../lib/collections/types';
import { objectLabel } from '../../lib/objectLabel';
import { lateText, newestFirst } from '../../lib/tasks/late';
import { byTopic, underTopic } from '../../lib/tasks/topics';
import type { TaskFiling, TaskItem } from '../../lib/tasks/types';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { AgendaSurface } from '../collection/surfaces/AgendaSurface';
import { toDisplayRow } from '../collection/surfaces/rowDisplay';
import { SurfaceCheck, SurfaceTitle } from '../collection/surfaces/SurfaceBits';
import type { DisplayRow, SurfaceCtx, SurfaceProps } from '../collection/surfaces/surfaceTypes';
import { keepRowFocus } from '../home/rowFocus';
import { undoToast } from '../home/undoToast';
import { showToast } from '../toast/toastStore';
import { Button } from '../ui/Button';
import { DateButton } from '../ui/DateButton';
import { DueBadge } from '../ui/DueBadge';
import { FileUnder } from './FileUnder';
import { TopicIcon } from './TopicIcon';
import { useSuggestions } from './useSuggestions';
import { useTopics } from './useTopics';

/**
 * The Tasks agenda: today, then what is overdue by topic, which is what makes a long list readable, then what is ahead,
 * what has no date and what is done.
 */
export function TasksByTopic(props: SurfaceProps): ReactElement {
  const { rows, ctx, lookups, today } = props;
  const placed = rows.map((row) => {
    const d = toDisplayRow(row, lookups);
    const open = !d.done || !!ctx.leaving?.has(row.id);
    return { row, at: !open ? 'rest' : d.due === today ? 'today' : d.due !== null && d.due < today ? 'before' : 'rest' };
  });
  const at = (where: string): Row[] => placed.filter((p) => p.at === where).map((p) => p.row);
  const [now, before, rest] = [at('today'), at('before'), at('rest')];
  return (
    <div className="topics">
      {now.length > 0 ? <AgendaSurface {...props} rows={now} /> : null}
      {before.length > 0 ? <Overdue {...props} rows={before} /> : null}
      {rest.length > 0 ? <AgendaSurface {...props} rows={rest} /> : null}
    </div>
  );
}

function Fold({ icon, name, tasks, start = true, children }: { icon: ReactNode; name: string; tasks: TaskItem[]; start?: boolean; children: ReactNode }): ReactElement {
  const [open, setOpen] = useState(start);
  return (
    <li className="topic">
      <button type="button" className="topic__h" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <ChevronRight size={14} className="topic__chev" aria-hidden="true" />
        {icon}
        <span className="topic__name">{name}</span>
        <span className="app-count">{tasks.length}</span>
      </button>
      {open ? children : null}
    </li>
  );
}

/** How late, which is also where its day is changed; a day being tried reads as that day. */
function LateDate({ row, d, ctx, date, today }: { row: Row; d: DisplayRow; ctx: SurfaceCtx; date: string; today: string }): ReactElement {
  const words = <span className="late">{lateText(date, today)}</span>;
  const onPick = ctx.moveDate?.(row);
  if (!onPick || d.done) return words;
  return (
    <DateButton value={date} id={row.id} about={d.title || 'Untitled'} onPick={onPick}>
      {(trying) => (trying ? <DueBadge due={trying} today={today} repeat={d.repeat} time={d.time} /> : words)}
    </DateButton>
  );
}

function Overdue({ rows, ctx, lookups, today }: SurfaceProps): ReactElement {
  const tasks = useWorkspaceSelector((s) => s.tasks);
  const objects = useWorkspaceSelector((s) => s.objects);
  const fileTodos = useWorkspaceSelector((s) => s.fileTodos);
  const index = useTopics();
  const rowOf = new Map(rows.map((r) => [r.id, r]));
  const taskOf = new Map(tasks.map((t) => [t.taskId, t]));
  const found = rows.flatMap((r) => taskOf.get(r.id) ?? []);
  // The latest to slip first, unless the view has a sort of its own.
  const listed = ctx.sort?.length ? found : found.sort(newestFirst);
  const { groups, single, loose } = byTopic(listed, index);
  const suggested = useSuggestions(loose, index);
  const offered = loose.filter((t) => suggested.has(t.taskId));
  const alone = loose.filter((t) => !suggested.has(t.taskId));

  const titleOf = (id: string) => objectLabel(objects.find((o) => o.id === id)?.title ?? '');
  const file = (filings: TaskFiling[]) => keepRowFocus(async () => {
    const did = await fileTodos(filings);
    if (did.length === 0) return; // it failed, and the workspace says why
    undoToast(did.length === 1 ? `Filed under ${titleOf(did[0].targetId)}` : `${did.length} to-dos filed`, () => void fileTodos(did, true).then((back) => {
      if (back.length < did.length) showToast({ key: 'filed', tone: 'error', text: 'A to-do changed since: take the link off in its note' });
    }));
  });

  /** `topicId`: its group's; null for one with no topic, which can be filed; undefined for a Task object on its own. */
  const line = (t: TaskItem, topicId?: string | null) => {
    const row = rowOf.get(t.taskId)!;
    const shown = toDisplayRow(row, lookups);
    const d = topicId ? { ...shown, title: underTopic(shown.title, titleOf(topicId)) } : shown;
    const leaving = d.done && ctx.leaving?.has(row.id);
    const guess = suggested.get(t.taskId);
    return (
      <li key={t.taskId} data-move={t.taskId} className={'app-srow' + (leaving ? ' app-srow--leave' : '')}>
        <SurfaceCheck row={row} d={d} ctx={ctx} />
        <SurfaceTitle row={row} d={d} ctx={ctx} />
        <span className="topic__end">
          {topicId === null ? <FileUnder text={d.title} index={index} onPick={(targetId) => void file([{ taskId: t.taskId, targetId }])} /> : null}
          {topicId === null && guess ? (
            <button type="button" className="topic__guess" aria-label={`File under ${titleOf(guess)}`} aria-description={d.title} onClick={() => void file([{ taskId: t.taskId, targetId: guess }])}>
              <TopicIcon id={guess} />{titleOf(guess)}?
            </button>
          ) : null}
          {t.date ? <LateDate row={row} d={d} ctx={ctx} date={t.date} today={today} /> : null}
        </span>
      </li>
    );
  };

  return (
    <div className="app-agenda">
      <section className="app-agenda__sec" aria-label="Overdue">
        <div className="app-agenda__h ov">Overdue<span className="app-count">{listed.length}</span></div>
        <ul className="app-list">
          {groups.map((g) => (
            <Fold key={g.topicId} icon={<TopicIcon id={g.topicId} />} name={titleOf(g.topicId)} tasks={g.tasks}>
              <ul className="topic__rows">{g.tasks.map((t) => line(t, g.topicId))}</ul>
            </Fold>
          ))}
          {single.length > 0 ? <li key="single" className="topic"><ul className="topic__rows topic__rows--single">{single.map((t) => line(t))}</ul></li> : null}
          {offered.length > 0 ? (
            <Fold key="offered" icon={<Sparkles size={15} className="topic__ic" aria-hidden="true" />} name="Suggestions" tasks={offered}>
              <div className="topic__offer">
                <span>These look like they belong to a note. Click the note to confirm.</span>
                {offered.length > 1 ? <Button variant="secondary" size="sm" onClick={() => void file(offered.map((t) => ({ taskId: t.taskId, targetId: suggested.get(t.taskId)! })))}>Confirm all {offered.length}</Button> : null}
              </div>
              <ul className="topic__rows">{offered.map((t) => line(t, null))}</ul>
            </Fold>
          ) : null}
          {alone.length > 0 ? (
            <Fold key="alone" start={groups.length + offered.length === 0} icon={<CalendarDays size={15} className="topic__ic" aria-hidden="true" />} name="Without a note" tasks={alone}>
              <ul className="topic__rows">{alone.map((t) => line(t, null))}</ul>
            </Fold>
          ) : null}
        </ul>
      </section>
    </div>
  );
}
