import { useEffect, useState } from 'react';
import type { AnnotoObject } from '../../types/domain';
import { useWorkspaceSelector, useWorkspaceStoreApi } from '../../stores/WorkspaceContext';
import { useCalendarSelector } from '../../stores/CalendarContext';
import { findMeetingType, meetingOfNote, noteForOccurrence, selfAddresses } from '../../lib/calendar/meetingNotes';
import { isEmptyPrep, meetingPrep, prepPeople, type MeetingPrep, type PrepRequest } from '../../lib/calendar/meetingPrep';
import type { MeetingRow } from '../../lib/calendar/today';
import { todayIso } from '../../lib/date/day';

const NONE: Record<string, MeetingPrep> = {};

/**
 * The prep of each request, by its key; a meeting with nothing found has no entry. Worked out
 * again when objects or to-dos change, never per render.
 */
export function useMeetingPreps(requests: Record<string, PrepRequest>): Record<string, MeetingPrep> {
  const ws = useWorkspaceStoreApi();
  const objects = useWorkspaceSelector((s) => s.objects);
  const tasks = useWorkspaceSelector((s) => s.tasks);
  const [preps, setPreps] = useState(NONE);
  // The requests as text: a new object with the same content is the same ask.
  const asked = JSON.stringify(requests);

  useEffect(() => {
    const wanted = Object.entries(JSON.parse(asked) as Record<string, PrepRequest>);
    if (!wanted.length) return;
    let live = true;
    Promise.all(wanted.map(async ([key, req]) => [key, await meetingPrep(ws.getState(), req)] as const))
      .then((found) => { if (live) setPreps(Object.fromEntries(found.filter(([, p]) => !isEmptyPrep(p)))); })
      .catch((e: unknown) => { if (live) ws.setState({ error: `Couldn't read the meeting prep: ${e instanceof Error ? e.message : String(e)}` }); });
    return () => { live = false; };
  }, [ws, asked, objects, tasks]);

  return asked === '{}' ? NONE : preps;
}

/** The key a meeting row is known by in the agenda. */
export const rowKey = (row: MeetingRow): string => `${row.occ.calendarId}:${row.occ.key}`;

/** Prep for a day's meetings still to come or under way; none on a day that is over. */
export function useAgendaPreps(rows: MeetingRow[], day: string): Record<string, MeetingPrep> {
  const objects = useWorkspaceSelector((s) => s.objects);
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const memory = useCalendarSelector((s) => s.memory);
  const calendars = useCalendarSelector((s) => s.calendars);
  const noteLinks = useCalendarSelector((s) => s.noteLinks);
  const self = selfAddresses(calendars);
  const ahead = day < todayIso() ? [] : rows.filter((r) => !r.past);
  const requests = Object.fromEntries(ahead.map((r) => {
    const noteId = noteForOccurrence(r.occ, day, objects, objectTypes, noteLinks);
    return [rowKey(r), { personIds: prepPeople(r.occ.attendees, noteId, objects, objectTypes, memory, self), day, noteId }];
  }));
  return useMeetingPreps(requests);
}

/**
 * Prep for a Meeting note until its meeting ends: its People and, when it belongs to a calendar
 * meeting, the attendees Annoto is sure of. Null for any other note, and once the meeting is over.
 */
export function useNotePrep(object: AnnotoObject, now: Date): MeetingPrep | null {
  const objects = useWorkspaceSelector((s) => s.objects);
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const memory = useCalendarSelector((s) => s.memory);
  const calendars = useCalendarSelector((s) => s.calendars);
  const noteLinks = useCalendarSelector((s) => s.noteLinks);
  const days = useCalendarSelector((s) => s.days);
  const loadDay = useCalendarSelector((s) => s.loadDay);

  const meetingType = findMeetingType(objectTypes);
  const dateDef = meetingType?.properties.find((p) => p.kind === 'date');
  const dated = object.typeId === meetingType?.id && dateDef ? object.properties?.[dateDef.id] : null;
  const day = typeof dated === 'string' ? dated : null;
  useEffect(() => { if (day) void loadDay(day); }, [day, loadDay]);

  const found = day ? meetingOfNote(object.id, objects, objectTypes, noteLinks, days) : null;
  const over = found ? Date.parse(found.occ.end) <= now.getTime() : !day || day < todayIso();
  const requests: Record<string, PrepRequest> = over || !day
    ? {}
    : { [object.id]: { personIds: prepPeople(found?.occ.attendees ?? [], object.id, objects, objectTypes, memory, selfAddresses(calendars)), day, noteId: object.id } };
  return useMeetingPreps(requests)[object.id] ?? null;
}
