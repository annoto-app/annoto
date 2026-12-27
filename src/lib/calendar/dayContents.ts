// What the Calendar shows on each day it draws (components/calendar): what is on the calendars, the objects dated that
// day, its Daily note, then its to-dos. Pure.
import type { AnnotoObject, ObjectType } from '../../types/domain';
import type { TaskItem } from '../tasks/types';
import { isoDayOf } from '../date/day';
import type { CalendarView } from './client';
import { findMeetingType, noteForOccurrence } from './meetingNotes';
import { dayMeetings, isMeeting } from './today';
import type { Occurrence } from './types';

export interface EventItem {
  /** A meeting (lib/calendar/today isMeeting, or anything with a Meeting note) opens its note; an event opens its day. */
  kind: 'meeting' | 'event';
  key: string;
  occ: Occurrence;
  /** A meeting's is the Meeting type's, as its note has; an event's is its calendar's. */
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
  | EventItem
  | { kind: 'object'; key: string; object: AnnotoObject }
  | { kind: 'daily'; key: string; object: AnnotoObject }
  /** `object`: a Task object, which moves to another day as any dated object does; null for a to-do written in a note. */
  | { kind: 'todo'; key: string; task: TaskItem; object: AnnotoObject | null };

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
 * Each day's contents, in order: all-day events, the rest by time, dated objects, the Daily note, to-dos (those with a time first). A
 * to-do written in a note shows while it is open, on its own day only: a late one stays there. A Task object shows done
 * or not, as every dated object does. A Meeting note is reached from its meeting, not listed again.
 */
export function dayContents(input: CalendarInput): Map<string, CalendarItem[]> {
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

  const eventsOn = (day: string): { items: EventItem[]; noteIds: Set<string> } => {
    // Only the order, the times and the colors are read here: what is past or next is the Daily note's to show.
    const { allDay, meetings } = dayMeetings(occurrences[day] ?? [], calendars, day, new Date());
    const noteIds = new Set<string>();
    const timed = meetings.map(({ occ, color, time }): EventItem => {
      const startDay = isoDayOf(new Date(occ.start));
      const noteId = noteForOccurrence(occ, startDay, notes, types, links);
      if (noteId) noteIds.add(noteId);
      const met = noteId !== null || isMeeting(occ);
      return {
        kind: met ? 'meeting' : 'event', key: `${occ.calendarId}:${occ.key}`, occ, color: (met && meetingType?.color) || color,
        time: startDay === day ? time.slice(0, 5) : null, range: time, day: startDay, hasNote: noteId !== null,
      };
    });
    const whole = allDay.map(({ occ, color }): EventItem => ({ kind: 'event', key: `${occ.calendarId}:${occ.key}`, occ, color, time: null, range: null, day, hasNote: false }));
    return { items: [...whole, ...timed], noteIds };
  };

  // Done before this visit goes last, so it never hides what is open; a tick now moves nothing.
  const rank = ({ task }: TodoItem) => (task.state === 'done' && !ticked.has(task.taskId) ? 1 : 0);
  const byTime = (a: TodoItem, b: TodoItem) => rank(a) - rank(b) || (a.task.time ?? NO_TIME).localeCompare(b.task.time ?? NO_TIME);

  return new Map(input.days.map((day): [string, CalendarItem[]] => {
    const events = eventsOn(day);
    const all = byDay.get(day) ?? [];
    const dated = all.filter((o) => o.typeId !== dailyNoteTypeId && !events.noteIds.has(o.id));
    const chips = dated.filter((o) => !taskOf.has(o.id)).map((object): CalendarItem => ({ kind: 'object', key: object.id, object }));
    const taskObjects = dated.flatMap((object): TodoItem[] => {
      const task = taskOf.get(object.id);
      return task ? [{ kind: 'todo', key: task.taskId, task, object }] : [];
    });
    const daily = all.filter((o) => o.typeId === dailyNoteTypeId).map((object): CalendarItem => ({ kind: 'daily', key: object.id, object }));
    const todos = [...taskObjects, ...(todosOn.get(day) ?? [])].sort(byTime);
    return [day, [...events.items, ...chips, ...daily, ...todos]];
  }));
}

export interface MonthLines {
  /** Each a chip of its own, Task objects among them. */
  chips: CalendarItem[];
  /** The open to-dos written in notes: one line together. */
  todos: TaskItem[];
  /** What did not fit, to-dos counted one by one. */
  more: number;
}

/** A day of the month in at most `cap` lines: its chips, the Daily note after the rest, then its to-dos in one line. Past `cap`, the last line counts what is left. */
export function monthLines(items: readonly CalendarItem[], cap: number): MonthLines {
  const todos = items.flatMap((i) => (i.kind === 'todo' && !i.object && i.task.state !== 'done' ? [i.task] : []));
  const rest = items.filter((i) => i.kind !== 'daily' && !(i.kind === 'todo' && !i.object));
  const chips = [...rest, ...items.filter((i) => i.kind === 'daily')];
  if (chips.length + (todos.length > 0 ? 1 : 0) <= cap) return { chips, todos, more: 0 };
  return { chips: chips.slice(0, cap - 1), todos: [], more: chips.length - (cap - 1) + todos.length };
}
