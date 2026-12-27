import { useEffect, useMemo, useState } from 'react';
import { noteForOccurrence, selfAddresses } from '../../lib/calendar/meetingNotes';
import { prepPeople } from '../../lib/calendar/meetingPrep';
import type { MeetingRow } from '../../lib/calendar/today';
import { chooseLines, liveLines, type DayLine } from '../../lib/tasks/dayLines';
import type { TaskItem } from '../../lib/tasks/types';
import { useCalendarSelector } from '../../stores/CalendarContext';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useTopics } from './useTopics';

/** The day's lines are chosen once, on this computer. */
const KEY = 'annoto.dayLines';
interface Kept { day: string; /** Their task ids. */ chosen: readonly string[]; away: readonly string[] }

const isKept = (v: unknown): v is Kept => {
  const k = v as Partial<Kept> | null;
  return typeof k?.day === 'string' && Array.isArray(k.away) && Array.isArray(k.chosen);
};

function readKept(): Kept | null {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return isKept(kept) ? kept : null;
  } catch {
    return null; // unreadable: they are chosen again
  }
}

interface Request {
  today: string;
  tasks: TaskItem[];
  /** Null until the day's calendar is read: what a meeting is about comes first, so the choice waits for it. */
  meetings: MeetingRow[] | null;
}

/** The few overdue to-dos in sight today (lib/tasks/dayLines), and what sends one away for the day. */
export function useDayLines({ today, tasks, meetings }: Request): { lines: DayLine[]; sendAway: (taskId: string) => void } {
  const objects = useWorkspaceSelector((s) => s.objects);
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const memory = useCalendarSelector((s) => s.memory);
  const calendars = useCalendarSelector((s) => s.calendars);
  const noteLinks = useCalendarSelector((s) => s.noteLinks);
  const index = useTopics();
  const [stored, setKept] = useState(readKept);
  const kept = stored?.day === today ? stored : null;
  useEffect(() => { if (stored) localStorage.setItem(KEY, JSON.stringify(stored)); }, [stored]);

  if (!kept && meetings !== null) {
    const self = selfAddresses(calendars);
    const ahead = meetings.filter((m) => !m.past).map((m) => ({
      title: m.occ.title, time: m.time.slice(0, 5),
      personIds: prepPeople(m.occ.attendees, noteForOccurrence(m.occ, today, objects, objectTypes, noteLinks), objects, objectTypes, memory, self),
    }));
    const chosen = chooseLines({ tasks, today, index, meetings: ahead });
    // With nothing overdue there is nothing to keep to yet: notes brought in later today can still have some.
    if (chosen.length > 0) setKept({ day: today, chosen, away: [] });
  }
  const lines = useMemo(() => (kept ? liveLines(kept.chosen, kept.away, tasks, today, index) : []), [kept, tasks, today, index]);
  return { lines, sendAway: (taskId) => { if (kept) setKept({ ...kept, away: [...kept.away, taskId] }); } };
}
