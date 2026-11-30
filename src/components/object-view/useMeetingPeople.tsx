import { useEffect, type ReactNode } from 'react';
import type { AnnotoObject } from '../../types/domain';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useCalendarSelector } from '../../stores/CalendarContext';
import { findMeetingType, findPersonType, meetingOfNote, peopleDefOf, selfAddresses } from '../../lib/calendar/meetingNotes';
import { attendeeKey, matchAttendees, proposalsFor } from '../../lib/calendar/meetingPeople';
import { PeopleProposals } from './MeetingPeople';

export interface MeetingPeopleSlot {
  /** The People property the proposals belong to. */
  defId: string;
  extra: ReactNode;
  /** The person removed a linked chip: that attendee is not proposed again in this note. */
  onRemove(personId: string): void;
}

/**
 * The People field of a Meeting note that belongs to a meeting (meeting people spec §4.3): the
 * attendees Annoto knows but has not added (+), its doubts and new people (?). Null for any other
 * object. Nothing here writes into the note until the person clicks.
 */
export function useMeetingPeople(object: AnnotoObject): MeetingPeopleSlot | null {
  const objects = useWorkspaceSelector((s) => s.objects);
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const days = useCalendarSelector((s) => s.days);
  const noteLinks = useCalendarSelector((s) => s.noteLinks);
  const memory = useCalendarSelector((s) => s.memory);
  const calendars = useCalendarSelector((s) => s.calendars);
  const loadDay = useCalendarSelector((s) => s.loadDay);
  const leaveOut = useCalendarSelector((s) => s.leaveOut);

  const meetingType = findMeetingType(objectTypes);
  const dateDef = meetingType?.properties.find((p) => p.kind === 'date');
  const dated = object.typeId === meetingType?.id && dateDef ? object.properties?.[dateDef.id] : null;
  const day = typeof dated === 'string' ? dated : null;
  useEffect(() => { if (day) void loadDay(day); }, [day, loadDay]);

  const found = day ? meetingOfNote(object.id, objects, objectTypes, noteLinks, days) : null;
  const def = found && meetingType ? peopleDefOf(meetingType, objectTypes) : undefined;
  if (!found || !def) return null;

  const personType = findPersonType(objectTypes);
  const persons = personType ? objects.filter((o) => o.typeId === personType.id) : [];
  const self = selfAddresses(calendars);
  const attendees = found.occ.attendees.filter((a) => !a.email || !self.has(a.email));
  const linked = object.properties?.[def.id];
  const ids = Array.isArray(linked) ? linked.filter((x): x is string => typeof x === 'string') : [];
  const proposals = proposalsFor(object.id, attendees, persons, ids, memory, self);

  return {
    defId: def.id,
    extra: proposals.length ? <PeopleProposals noteId={object.id} defId={def.id} proposals={proposals} persons={persons} /> : null,
    onRemove: (personId) => {
      const matches = matchAttendees(attendees, persons, memory);
      attendees.forEach((a, i) => {
        const m = matches[i];
        if (m.kind === 'sure' && m.personId === personId) void leaveOut(object.id, attendeeKey(a));
      });
    },
  };
}

