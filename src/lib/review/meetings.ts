// The Weekly review's meetings and the people met at them (docs/weekly-review.md). Pure.
import type { AnnotoObject, ObjectType } from '../../types/domain';
import type { CalendarView } from '../calendar/client';
import type { Occurrence } from '../calendar/types';
import { dayMeetings, isMeeting } from '../calendar/today';
import { findMeetingType, findPersonType, noteForOccurrence, peopleDefOf } from '../calendar/meetingNotes';
import { matchAttendees, type AttendeeMemory } from '../calendar/meetingPeople';
import { isoDayOf } from '../date/day';

/** A meeting of the week: from a calendar (`time` set), or a Meeting note of the week no calendar holds. */
export interface WeekMeeting {
  key: string;
  day: string;
  /** '10:00–10:30', 24-hour local; null for a Meeting note without a calendar event. */
  time: string | null;
  title: string;
  noteId: string | null;
  /** The Person notes it was with. */
  people: string[];
}

export interface MeetingInputs {
  days: string[];
  /** Calendar occurrences by day, as the calendar store keeps them. */
  occurrences: Record<string, Occurrence[] | undefined>;
  calendars: CalendarView[];
  objects: AnnotoObject[];
  types: ObjectType[];
  links: Record<string, string>;
  memory: AttendeeMemory;
  /** The person's own addresses: never someone they met. */
  self: Set<string>;
  now: Date;
}

const relationIds = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []);

/**
 * The week's meetings that have begun, in order: the calendars' (the same one twice, once; an event with no people,
 * no call and no Meeting note is not one: lib/calendar/today isMeeting), then the
 * week's Meeting notes no calendar event holds. People: those the note links in its People property, and the
 * attendees Annoto is sure about (lib/calendar/meetingPeople).
 */
export function weekMeetings(input: MeetingInputs): WeekMeeting[] {
  const { days, objects, types, links, memory, self, now } = input;
  const meetingType = findMeetingType(types);
  const personType = findPersonType(types);
  const persons = personType ? objects.filter((o) => o.typeId === personType.id) : [];
  const personIds = new Set(persons.map((p) => p.id));
  const peopleDef = meetingType ? peopleDefOf(meetingType, types) : undefined;
  const dateDef = meetingType?.properties.find((p) => p.kind === 'date');
  const byId = new Map(objects.map((o) => [o.id, o]));
  const linked = (noteId: string | null): string[] =>
    noteId && peopleDef ? relationIds(byId.get(noteId)?.properties?.[peopleDef.id]).filter((id) => personIds.has(id)) : [];

  const seen = new Set<string>();
  const attached = new Set<string>();
  const fromCalendar = days.flatMap((day) =>
    dayMeetings(input.occurrences[day] ?? [], input.calendars, day, now).meetings
      .filter(({ occ }) => Date.parse(occ.start) <= now.getTime() && !seen.has(`${occ.key}|${occ.start}`))
      .flatMap(({ occ, time }): WeekMeeting[] => {
        seen.add(`${occ.key}|${occ.start}`);
        const noteId = noteForOccurrence(occ, day, objects, types, links);
        if (!noteId && !isMeeting(occ)) return [];
        if (noteId) attached.add(noteId);
        const others = occ.attendees.filter((a) => !a.email || !self.has(a.email.trim().toLowerCase()));
        const sure = matchAttendees(others, persons, memory).flatMap((m) => (m.kind === 'sure' ? [m.personId] : []));
        return [{ key: occ.key, day, time, title: occ.title, noteId, people: [...new Set([...linked(noteId), ...sure])] }];
      }));

  const today = days.find((d) => d === isoDayOf(now)) ?? null;
  const last = today ?? days[days.length - 1];
  const byHand = meetingType && dateDef
    ? objects
      .filter((o) => o.typeId === meetingType.id && !attached.has(o.id))
      .map((o) => ({ o, day: o.properties?.[dateDef.id] }))
      .filter((x): x is { o: AnnotoObject; day: string } => typeof x.day === 'string' && x.day >= days[0] && x.day <= last)
      .sort((a, b) => a.day.localeCompare(b.day) || a.o.createdAt.localeCompare(b.o.createdAt))
      .map(({ o, day }): WeekMeeting => ({ key: o.id, day, time: null, title: o.title, noteId: o.id, people: linked(o.id) }))
    : [];

  return [...fromCalendar, ...byHand].sort((a, b) => a.day.localeCompare(b.day));
}

export interface PersonMet {
  personId: string;
  meetings: number;
}

/** Everyone met in `meetings`, the most meetings first, then by name. */
export function peopleMet(meetings: WeekMeeting[], objects: AnnotoObject[]): PersonMet[] {
  const counts = new Map<string, number>();
  for (const m of meetings) for (const id of m.people) counts.set(id, (counts.get(id) ?? 0) + 1);
  const titles = new Map(objects.filter((o) => counts.has(o.id)).map((o) => [o.id, o.title]));
  const title = (id: string) => titles.get(id) ?? '';
  return [...counts].map(([personId, n]) => ({ personId, meetings: n }))
    .sort((a, b) => b.meetings - a.meetings || title(a.personId).localeCompare(title(b.personId)));
}
