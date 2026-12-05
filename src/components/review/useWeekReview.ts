import { useEffect, useMemo, useState } from 'react';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useCalendarSelector } from '../../stores/CalendarContext';
import { findMeetingType, selfAddresses } from '../../lib/calendar/meetingNotes';
import { lastRecording } from '../../lib/editor/MeetingRecordingNode';
import { reviewNotes, reviewTasks, weekDays, weekInstants, type NoteReview, type TaskReview } from '../../lib/review/week';
import { peopleMet, weekMeetings, type PersonMet, type WeekMeeting } from '../../lib/review/meetings';
import { todayIso } from '../../lib/date/day';
import { useNow } from '../home/useNow';

const MINUTE = 60_000;

export interface WeekReview {
  tasks: TaskReview;
  meetings: WeekMeeting[];
  /** Meeting note id → its recording's summary. */
  summaries: Record<string, string>;
  people: PersonMet[];
  notes: NoteReview;
}

type Saves = { objectId: string; at: string }[];

/**
 * Everything the Weekly review shows for the week starting `start` (a Monday). To-dos and notes come from what the
 * workspace already holds; the version history's save times, the week's calendar days and its meeting notes'
 * summaries are read once per week. Nothing here scans every note's text.
 */
export function useWeekReview(start: string): WeekReview {
  const objects = useWorkspaceSelector((s) => s.objects);
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const tasks = useWorkspaceSelector((s) => s.tasks);
  const dailyNoteTypeId = useWorkspaceSelector((s) => s.dailyNoteTypeId);
  const savedBetween = useWorkspaceSelector((s) => s.savedBetween);
  const getDoc = useWorkspaceSelector((s) => s.getDoc);
  const calendars = useCalendarSelector((s) => s.calendars);
  const calendarDays = useCalendarSelector((s) => s.days);
  const loadDay = useCalendarSelector((s) => s.loadDay);
  const links = useCalendarSelector((s) => s.noteLinks);
  const memory = useCalendarSelector((s) => s.memory);
  const now = useNow(MINUTE);
  const today = todayIso();
  const days = useMemo(() => weekDays(start), [start]);

  useEffect(() => { for (const day of days) void loadDay(day); }, [days, loadDay]);

  const [saves, setSaves] = useState<{ start: string; list: Saves }>({ start: '', list: [] });
  useEffect(() => {
    let live = true;
    const { from, to } = weekInstants(start);
    savedBetween(from, to)
      .then((list) => { if (live) setSaves({ start, list }); })
      // The history is a hint: without it, a note counts the day of its last edit.
      .catch((e: unknown) => console.warn('[annoto] reading the week’s saves failed:', e));
    return () => { live = false; };
  }, [start, savedBetween, objects]);

  const meetings = useMemo(() => weekMeetings({
    days, occurrences: calendarDays, calendars, objects, types: objectTypes, links, memory, self: selfAddresses(calendars), now,
  }), [days, calendarDays, calendars, objects, objectTypes, links, memory, now]);

  // The meeting notes and when each last changed: a summary written meanwhile is read again.
  const updatedAt = useMemo(() => new Map(objects.map((o) => [o.id, o.updatedAt])), [objects]);
  const noteKey = meetings.flatMap((m) => (m.noteId ? [`${m.noteId}@${updatedAt.get(m.noteId) ?? ''}`] : [])).join(',');
  const [summaries, setSummaries] = useState<Record<string, string>>({});
  useEffect(() => {
    let live = true;
    const ids = noteKey ? noteKey.split(',').map((k) => k.slice(0, k.indexOf('@'))) : [];
    void Promise.all(ids.map(async (id) => [id, lastRecording(await getDoc(id))?.summary?.trim() ?? ''] as const))
      .then((pairs) => { if (live) setSummaries(Object.fromEntries(pairs.filter(([, s]) => s))); })
      .catch((e: unknown) => console.warn('[annoto] reading the week’s meeting summaries failed:', e));
    return () => { live = false; };
  }, [noteKey, getDoc]);

  const meetingTypeId = findMeetingType(objectTypes)?.id ?? null;
  return useMemo(() => ({
    tasks: reviewTasks(tasks, start, today),
    meetings,
    summaries,
    people: peopleMet(meetings, objects),
    notes: reviewNotes(objects, saves.start === start ? saves.list : [], start,
      (o) => o.inbox || o.typeId === dailyNoteTypeId || o.typeId === meetingTypeId),
  }), [tasks, start, today, meetings, summaries, objects, saves, dailyNoteTypeId, meetingTypeId]);
}
