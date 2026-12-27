// What the Calendar shows on each day it draws (components/calendar): the meetings, the objects dated that day, then its
// to-dos. Pure.
import type { AnnotoObject, ObjectType } from '../../types/domain';
import type { TaskItem } from '../tasks/types';
import { isoDayOf } from '../date/day';
import type { CalendarView } from './client';
import { findMeetingType, noteForOccurrence } from './meetingNotes';
import { dayMeetings } from './today';
import type { Occurrence } from './types';

export interface MeetingItem {
  kind: 'meeting';
  key: string;
  occ: Occurrence;
  /** Its calendar's. */
  color: string;
  /** When it starts, '10:00'; null for an all-day event, and for one still running from the day before. */
  time: string | null;
  /** '10:00–10:30'; null for an all-day event. */
  range: string | null;
  /** The day it starts on: its Meeting note's date. */
  day: string;
  hasNote: boolean;
}

export type CalendarItem =
  | MeetingItem
  | { kind: 'object'; key: string; object: AnnotoObject }
  /** `object`: a Task object, which moves to another day as any dated object does; null for a to-do written in a note. */
  | { kind: 'todo'; key: string; task: TaskItem; object: AnnotoObject | null };

export interface DayContents {
  items: CalendarItem[];
  /** The day has a Daily note. */
  hasNote: boolean;
}

export interface CalendarInput {
  days: readonly string[];
  /** Objects by day, Daily notes among them (lib/date/calendar objectsByDay). */
  byDay: ReadonlyMap<string, AnnotoObject[]>;
  objects: AnnotoObject[];
  types: ObjectType[];
  dailyNoteTypeId: string | null;
  tasks: TaskItem[];
  /** To-dos ticked since the view opened: done, they keep their place, crossed out. */
  ticked: ReadonlySet<string>;
  /** Calendar occurrences by day, as the calendar store keeps them. */
  occurrences: Record<string, Occurrence[] | undefined>;
  calendars: CalendarView[];
  links: Record<string, string>;
}

type TodoItem = Extract<CalendarItem, { kind: 'todo' }>;

/** After every time of day: a to-do without one goes last. */
const NO_TIME = '24:00';

/**
 * Each day's contents, in order: all-day events, meetings by time, dated objects, to-dos (those with a time first). A
 * to-do written in a note shows while it is open, on its own day only: a late one stays there. A Task object shows done
 * or not, as every dated object does. A Meeting note is reached from its meeting, not listed again.
 */
export function dayContents(input: CalendarInput): Map<string, DayContents> {
  const { byDay, objects, types, dailyNoteTypeId, tasks, ticked, occurrences, calendars, links } = input;
  const meetingType = findMeetingType(types);
  const notes = meetingType ? objects.filter((o) => o.typeId === meetingType.id) : [];
  const taskOf = new Map(tasks.filter((t) => t.kind === 'object').map((t) => [t.objectId, t]));
  const days = new Set(input.days);
  const todosOn = new Map<string, TodoItem[]>();
  for (const task of tasks) {
    if (task.kind !== 'todo' || !task.date || !days.has(task.date) || (task.state === 'done' && !ticked.has(task.taskId))) continue;
    todosOn.set(task.date, [...(todosOn.get(task.date) ?? []), { kind: 'todo', key: task.taskId, task, object: null }]);
  }

  const meetingsOn = (day: string): { items: MeetingItem[]; noteIds: Set<string> } => {
    // Only the order, the times and the colors are read here: what is past or next is the Daily note's to show.
    const { allDay, meetings } = dayMeetings(occurrences[day] ?? [], calendars, day, new Date());
    const noteIds = new Set<string>();
    const timed = meetings.map(({ occ, color, time }): MeetingItem => {
      const startDay = isoDayOf(new Date(occ.start));
      const noteId = noteForOccurrence(occ, startDay, notes, types, links);
      if (noteId) noteIds.add(noteId);
      return { kind: 'meeting', key: `${occ.calendarId}:${occ.key}`, occ, color, time: startDay === day ? time.slice(0, 5) : null, range: time, day: startDay, hasNote: noteId !== null };
    });
    const whole = allDay.map(({ occ, color }): MeetingItem => ({ kind: 'meeting', key: `${occ.calendarId}:${occ.key}`, occ, color, time: null, range: null, day, hasNote: false }));
    return { items: [...whole, ...timed], noteIds };
  };

  // Done before this visit goes last, so it never hides what is open; a tick now moves nothing.
  const rank = ({ task }: TodoItem) => (task.state === 'done' && !ticked.has(task.taskId) ? 1 : 0);
  const byTime = (a: TodoItem, b: TodoItem) => rank(a) - rank(b) || (a.task.time ?? NO_TIME).localeCompare(b.task.time ?? NO_TIME);

  return new Map(input.days.map((day): [string, DayContents] => {
    const meetings = meetingsOn(day);
    const all = byDay.get(day) ?? [];
    const dated = all.filter((o) => o.typeId !== dailyNoteTypeId && !meetings.noteIds.has(o.id));
    const chips = dated.filter((o) => !taskOf.has(o.id)).map((object): CalendarItem => ({ kind: 'object', key: object.id, object }));
    const taskObjects = dated.flatMap((object): TodoItem[] => {
      const task = taskOf.get(object.id);
      return task ? [{ kind: 'todo', key: task.taskId, task, object }] : [];
    });
    const todos = [...taskObjects, ...(todosOn.get(day) ?? [])].sort(byTime);
    return [day, { items: [...meetings.items, ...chips, ...todos], hasNote: all.some((o) => o.typeId === dailyNoteTypeId) }];
  }));
}
