import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { dateLabel } from '../../../lib/date/day';
import { findMeetingType, findPersonType } from '../../../lib/calendar/meetingNotes';
import { initials } from '../../../lib/home/waiting';
import { todoProgress } from '../../../lib/tasks/progress';
import type { TaskItem } from '../../../lib/tasks/types';
import type { Row } from '../../../lib/collections/types';
import { useCalendarSelector } from '../../../stores/CalendarContext';
import { useWorkspaceSelector } from '../../../stores/WorkspaceContext';
import type { AnnotoObject } from '../../../types/domain';
import { isBlockRow } from './rowLookups';

/** ponytail: the cards past this keep their icon; read on scroll if galleries this long turn up. */
export const PREVIEW_LIMIT = 300;
const TODO_LINES = 3;
/** The time a meeting's note opens with (lib/calendar/meetingNotes). */
const NOTE_TIME = /^(\d\d:\d\d)–/;

/** The start of the text of these objects, read in one query. */
function useNoteHeads(ids: string[]): Map<string, string> {
  const noteHeads = useWorkspaceSelector((s) => s.noteHeads);
  const version = useWorkspaceSelector((s) => s.catalogVersion);
  const [heads, setHeads] = useState<Map<string, string>>(() => new Map());
  const wanted = ids.join();
  useEffect(() => {
    let stale = false;
    noteHeads(wanted ? wanted.split(',') : []).then(
      (found) => { if (!stale) setHeads(found); },
      // The cards keep their icons: nothing is lost, and each still opens.
      (error: unknown) => console.warn('[annoto] card previews could not be read:', error),
    );
    return () => { stale = true; };
  }, [noteHeads, wanted, version]);
  return heads;
}

function openTodos(tasks: TaskItem[]): Map<string, string[]> {
  const byNote = new Map<string, string[]>();
  for (const t of tasks) {
    if (t.kind !== 'todo' || t.state === 'done' || !t.text.trim()) continue;
    byNote.set(t.objectId, [...(byNote.get(t.objectId) ?? []), t.text]);
  }
  return byNote;
}

function Todos({ open, tasks, objectId }: { open: string[]; tasks: TaskItem[]; objectId: string }): ReactNode {
  const progress = todoProgress(tasks, objectId);
  return (
    <>
      {progress ? <span className="app-gcard__bar"><span style={{ width: `${(100 * progress.done) / progress.total}%` }} /></span> : null}
      {open.slice(0, TODO_LINES).map((text, i) => <span key={i} className="app-gcard__todo"><span>{text}</span></span>)}
    </>
  );
}

/** What a card's cover shows, from text the store and the word index already hold; null leaves the type's icon. */
export function useCardPreviews(rows: Row[], today: string): (row: Row) => ReactNode {
  const tasks = useWorkspaceSelector((s) => s.tasks);
  const types = useWorkspaceSelector((s) => s.objectTypes);
  const days = useCalendarSelector((s) => s.days);
  const noteLinks = useCalendarSelector((s) => s.noteLinks);
  const heads = useNoteHeads(rows.filter((r) => !isBlockRow(r)).slice(0, PREVIEW_LIMIT).map((r) => r.id));
  const todos = useMemo(() => openTodos(tasks), [tasks]);
  const personType = findPersonType(types)?.id;
  const meetingType = findMeetingType(types);
  const dateProp = meetingType?.properties.find((p) => p.kind === 'date')?.id;

  function meeting(o: AnnotoObject, head: string): ReactNode {
    const day = dateProp ? o.properties?.[dateProp] : null;
    if (typeof day !== 'string') return null;
    // Only days the calendar has already read: a card never makes it read one.
    const key = Object.keys(noteLinks).find((k) => noteLinks[k] === o.id);
    const occ = days[day]?.find((x) => x.key === key && !x.allDay);
    const time = occ ? new Date(occ.start).toTimeString().slice(0, 5) : NOTE_TIME.exec(head)?.[1];
    // No time to show: what is inside says more than the date the card already lists.
    return time ? (
      <>
        <span className="app-gcard__big">{time}</span>
        <span className="app-gcard__when">{dateLabel(day, today)}</span>
      </>
    ) : null;
  }

  return (row) => {
    if (isBlockRow(row)) return null;
    const o = row as AnnotoObject;
    if (o.typeId === personType) {
      const letters = initials(o.title);
      return letters ? <span className="app-gcard__initials">{letters}</span> : null;
    }
    const head = heads.get(o.id) ?? '';
    const timed = o.typeId === meetingType?.id ? meeting(o, head) : null;
    if (timed) return timed;
    const open = todos.get(o.id);
    if (open) return <Todos open={open} tasks={tasks} objectId={o.id} />;
    const text = head.replaceAll('[embedded object]', '').trim();
    return text ? <span className="app-gcard__text">{text}</span> : null;
  };
}
