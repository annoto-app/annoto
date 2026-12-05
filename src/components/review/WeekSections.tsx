import { useState, type ReactElement, type ReactNode } from 'react';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { TaskRow } from '../task-row/TaskRow';
import { ObjectRefChip } from '../object-chip/ObjectRefChip';
import { ObjectRefList } from '../object-chip/ObjectRefList';
import { EmptyState } from '../ui/EmptyState';
import { CalendarDays, CheckSquare, FileText } from '../../lib/icons/ui';
import { Users } from 'lucide-react';
import { isoDayOf, shortDate } from '../../lib/date/day';
import type { TaskItem } from '../../lib/tasks/types';
import type { WeekReview } from './useWeekReview';

/** Past this many rows a list shows "Show all N". */
const SHOWN = 8;

interface Open {
  object(id: string): void;
  day(iso: string): void;
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
const weekday = (iso: string): string => shortDate(iso).split(',')[0];

/** A section: its title, its count, then its rows or its empty state. */
function Section({ id, title, count, icon, empty, children }: { id: string; title: string; count: number; icon: ReactNode; empty: string; children: ReactNode }): ReactElement {
  return (
    <section className="review-sec" aria-labelledby={id}>
      <h2 className="home-sec__title review-sec__h" id={id}>{title}{count > 0 && <span className="home-sec__count">{count}</span>}</h2>
      {count === 0 ? <EmptyState icon={icon} title={empty} /> : children}
    </section>
  );
}

/** The first SHOWN items, and a button for the rest. */
function Capped<T>({ items, render }: { items: T[]; render: (item: T) => ReactNode }): ReactElement {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, SHOWN);
  return (
    <>
      {shown.map(render)}
      {items.length > SHOWN && !all && (
        <button type="button" className="home-more" onClick={() => setAll(true)}>Show all {items.length}</button>
      )}
    </>
  );
}

/** A group's eyebrow and count, as the Daily's rail shows them; `late` in its red with the dot. */
function GroupHead({ label, n, late = false }: { label: string; n: number; late?: boolean }): ReactElement {
  return (
    <div className="day-railsec__h">
      {late && <span className="day-railsec__dot" aria-hidden="true" />}
      <span className="day-railsec__lbl">{label}</span>
      <span className="day-railsec__n">{n}</span>
    </div>
  );
}

function TaskGroup({ label, late = false, tasks, today, open, times }: { label: string; late?: boolean; tasks: TaskItem[]; today: string; open: Open; times?: Map<string, number> }): ReactElement | null {
  const cycleTodo = useWorkspaceSelector((s) => s.cycleTodo);
  if (tasks.length === 0) return null;
  return (
    <div className={`day-railsec review-group${late ? ' day-railsec--ovd' : ''}`} role="group" aria-label={label}>
      <GroupHead label={label} n={tasks.length} late={late} />
      <Capped items={tasks} render={(t) => (
        <TaskRow key={t.taskId} task={t} todayStr={today} onCycle={(id) => void cycleTodo(id)} onSelect={open.object} times={times?.get(t.taskId)} />
      )} />
    </div>
  );
}

export function TasksSection({ review, today, open }: { review: WeekReview; today: string; open: Open }): ReactElement {
  const { done, overdue, open: still } = review.tasks;
  const times = new Map(done.map((d) => [d.task.taskId, d.times]));
  return (
    <Section id="review-tasks" title="To-dos" count={done.length + overdue.length + still.length} icon={<CheckSquare />} empty="No to-dos dated this week">
      <TaskGroup label="Done" tasks={done.map((d) => d.task)} today={today} open={open} times={times} />
      <TaskGroup label="Overdue" late tasks={overdue} today={today} open={open} />
      <TaskGroup label="Still open" tasks={still} today={today} open={open} />
    </Section>
  );
}

export function MeetingsSection({ review, open }: { review: WeekReview; open: Open }): ReactElement {
  return (
    <Section id="review-meetings" title="Meetings" count={review.meetings.length} icon={<CalendarDays />} empty="No meetings this week">
      <ul className="review-list">
        <Capped items={review.meetings} render={(m) => {
          const summary = m.noteId ? review.summaries[m.noteId] : undefined;
          return (
            <li key={`${m.key}|${m.day}`} className="review-meeting">
              <span className="review-meeting__when">{weekday(m.day)}{m.time ? ` ${m.time.slice(0, 5)}` : ''}</span>
              <div className="review-meeting__body">
                <button type="button" className="review-meeting__title" data-tooltip={m.noteId ? 'Open its note' : 'Open the day'} aria-description={m.noteId ? 'Open its note' : 'Open the day'}
                  onClick={() => (m.noteId ? open.object(m.noteId) : open.day(m.day))}>
                  {m.title || 'Untitled'}
                </button>
                {summary && <p className="review-meeting__summary">{summary}</p>}
              </div>
            </li>
          );
        }} />
      </ul>
    </Section>
  );
}

export function PeopleSection({ review, open }: { review: WeekReview; open: Open }): ReactElement {
  return (
    <Section id="review-people" title="People met" count={review.people.length} icon={<Users />} empty="No one from your notes was in this week’s meetings">
      <ul className="review-people">
        {review.people.map((p) => (
          <li key={p.personId} className="review-person">
            <ObjectRefChip objectId={p.personId} onSelect={open.object} />
            {p.meetings > 1 && <span className="review-person__n" role="img" aria-label={plural(p.meetings, 'meeting', 'meetings')} data-tooltip={plural(p.meetings, 'meeting', 'meetings')}>×{p.meetings}</span>}
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function NotesSection({ review, open }: { review: WeekReview; open: Open }): ReactElement {
  const { created, edited } = review.notes;
  return (
    <Section id="review-notes" title="Notes" count={created.length + edited.length} icon={<FileText />} empty="No notes made or edited this week">
      {created.length > 0 && (
        <div className="day-railsec review-group" role="group" aria-label="New">
          <GroupHead label="New" n={created.length} />
          <ObjectRefList>
            <Capped items={created} render={(o) => (
              <li key={o.id}>
                <ObjectRefChip objectId={o.id} object={o} variant="row" menu meta={weekday(isoDayOf(new Date(o.createdAt)))} onSelect={open.object} />
              </li>
            )} />
          </ObjectRefList>
        </div>
      )}
      {edited.length > 0 && (
        <div className="day-railsec review-group" role="group" aria-label="Most edited">
          <GroupHead label="Most edited" n={edited.length} />
          <ObjectRefList>
            <Capped items={edited} render={(n) => (
              <li key={n.object.id}>
                <ObjectRefChip
                  objectId={n.object.id}
                  object={n.object}
                  variant="row"
                  menu
                  meta={<span data-tooltip="Days it was edited on">{plural(n.days, 'day', 'days')}</span>}
                  onSelect={open.object}
                />
              </li>
            )} />
          </ObjectRefList>
        </div>
      )}
    </Section>
  );
}
