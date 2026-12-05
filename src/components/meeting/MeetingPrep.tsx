import type { ReactElement, ReactNode } from 'react';
import type { MeetingPrep } from '../../lib/calendar/meetingPrep';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { dateLabel, todayIso } from '../../lib/date/day';
import { ObjectRefChip } from '../object-chip/ObjectRefChip';
import { TaskRow } from '../task-row/TaskRow';

interface PanelProps {
  prep: MeetingPrep;
  onOpen(objectId: string): void;
  id?: string;
}

function Section({ label, children }: { label: string; children: ReactNode }): ReactElement {
  return (
    <div className="mprep__sec">
      <p className="mprep__h">{label}</p>
      {children}
    </div>
  );
}

/**
 * A meeting's prep (meeting prep, round 2 #3): what the last meeting with these people decided,
 * the open to-dos that name them or came out of their meetings (the rows of Overdue and Due), and
 * the earlier meetings and notes as chips. The caller shows nothing when nothing was found.
 */
export function MeetingPrepPanel({ prep, onOpen, id }: PanelProps): ReactElement {
  const cycleTodo = useWorkspaceSelector((s) => s.cycleTodo);
  const { lastTime, todos } = prep;
  const today = todayIso();
  const earlier = [...prep.meetings.filter((m) => m.id !== lastTime?.noteId), ...prep.notes];
  return (
    <div className="mprep" id={id}>
      {lastTime ? (
        <Section label="Last time">
          <div className="mprep__last">
            <ObjectRefChip objectId={lastTime.noteId} variant="inline" onSelect={onOpen} />
            <span className="mprep__date">{dateLabel(lastTime.date, today)}</span>
          </div>
          {lastTime.summary ? <p className="mprep__summary">{lastTime.summary}</p> : null}
          {lastTime.decisions.length ? (
            <ul className="mprep__decisions">{lastTime.decisions.map((d) => <li key={d}>{d}</li>)}</ul>
          ) : null}
        </Section>
      ) : null}
      {todos.length ? (
        <Section label="Open to-dos">
          {todos.map((t) => <TaskRow key={t.taskId} task={t} todayStr={today} onCycle={(taskId) => void cycleTodo(taskId)} onSelect={onOpen} />)}
        </Section>
      ) : null}
      {earlier.length ? (
        <Section label="Earlier">
          <div className="mprep__chips">{earlier.map((l) => <ObjectRefChip key={l.id} objectId={l.id} variant="inline" onSelect={onOpen} />)}</div>
        </Section>
      ) : null}
    </div>
  );
}

/** The Meeting note's right column before its meeting is over. */
export function PrepRail({ prep, onOpen }: { prep: MeetingPrep; onOpen(objectId: string): void }): ReactElement {
  return (
    <aside className="day-grid__rail meeting-rail" aria-label="Meeting prep">
      <section className="day-railsec">
        <div className="day-railsec__h"><h2 className="day-railsec__lbl">Prep</h2></div>
        <MeetingPrepPanel prep={prep} onOpen={onOpen} />
      </section>
    </aside>
  );
}
