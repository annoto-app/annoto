import { describe, expect, it } from 'vitest';
import type { AnnotoObject, ObjectType } from '../../types/domain';
import type { TaskItem } from '../tasks/types';
import { objectsByDay } from '../date/calendar';
import type { CalendarView } from './client';
import { dayContents, type CalendarInput, type CalendarItem } from './dayContents';
import type { Occurrence } from './types';

const DAY = '2026-12-16';
const NEXT = '2026-12-17';
const at = (day: string, h: number, m = 0) => { const [y, mo, d] = day.split('-').map(Number); return new Date(y, mo - 1, d, h, m).toISOString(); };
const occ = (key: string, start: string, end: string, extra: Partial<Occurrence> = {}): Occurrence => ({
  key, calendarId: 'work', start, end, allDay: false, title: key, location: null, description: null, attendees: [], videoUrl: null, ...extra,
});
const type = (id: string, name: string, properties: ObjectType['properties'] = [{ id: 'date', name: 'Date', kind: 'date' }]): ObjectType => ({
  id, name, icon: null, color: null, isBuiltin: false, properties, createdAt: '', updatedAt: '',
});
const object = (id: string, typeId: string, title: string, day: string | null = null): AnnotoObject => ({
  id, typeId, title, properties: day ? { date: day } : null, inbox: false, createdAt: '', updatedAt: '',
});
const todo = (text: string, date: string | null, extra: Partial<TaskItem> = {}): TaskItem => ({
  taskId: text, objectId: 'n1', text, state: 'open', date, kind: 'todo', sourceTitle: 'Note', sourceTypeId: 'page', ...extra,
});
const WORK: CalendarView = { id: 'work', name: 'Work', color: 'blue', host: 'calendar.example.com', address: null };
const HOME: CalendarView = { ...WORK, id: 'home', name: 'Personal', color: 'green' };
const TYPES = [type('daily', 'Daily Note', []), type('meeting', 'Meeting'), type('book', 'Book'), type('task', 'Task')];

function contents(input: Partial<CalendarInput>) {
  const objects = input.objects ?? [];
  return dayContents({
    days: [DAY, NEXT], byDay: objectsByDay(objects, TYPES, 'daily'), objects, types: TYPES, dailyNoteTypeId: 'daily',
    tasks: [], ticked: new Set(), occurrences: {}, calendars: [WORK, HOME], links: {}, ...input,
  });
}
const label = (i: CalendarItem): string =>
  i.kind === 'meeting' ? `${i.time ?? 'all day'} ${i.occ.title}` : i.kind === 'object' ? i.object.title : `[${i.task.state}] ${i.task.text}`;
const on = (day: string, input: Partial<CalendarInput>) => contents(input).get(day)!.items.map(label);

describe('dayContents', () => {
  it('lists all-day events, meetings by time from every calendar, objects, then to-dos, timed ones first', () => {
    const input = {
      occurrences: { [DAY]: [
        occ('Review', at(DAY, 17), at(DAY, 18)),
        occ('Dentist', at(DAY, 9, 30), at(DAY, 10), { calendarId: 'home' }),
        occ('Fair', DAY, NEXT, { allDay: true }),
      ] },
      objects: [object('b', 'book', 'Dune', DAY)],
      tasks: [todo('Buy milk', DAY), todo('Call Ada', DAY, { time: '09:00' }), todo('No date', null), todo('Another day', '2026-12-20')],
    };
    expect(on(DAY, input)).toEqual(['all day Fair', '09:30 Dentist', '17:00 Review', 'Dune', '[open] Call Ada', '[open] Buy milk']);
    expect(on(NEXT, input)).toEqual([]);
    const meetings = contents(input).get(DAY)!.items.flatMap((i) => (i.kind === 'meeting' ? [i.color] : []));
    expect(meetings).toEqual(['blue', 'green', 'blue']);
  });

  it('leaves out calendars no longer listed, and shows a meeting two of them hold once', () => {
    const same = { title: 'Sync' };
    const occurrences = { [DAY]: [
      occ('s', at(DAY, 10), at(DAY, 11), { ...same, calendarId: 'home' }), occ('s', at(DAY, 10), at(DAY, 11), same),
      occ('gone', at(DAY, 12), at(DAY, 13), { calendarId: 'removed' }),
    ] };
    expect(on(DAY, { occurrences })).toEqual(['10:00 Sync']);
  });

  it('a meeting past midnight gives its time on the day it starts only, and its note is of that day', () => {
    const late = occ('Launch', at(DAY, 23, 30), at(NEXT, 0, 30));
    const result = contents({ occurrences: { [DAY]: [late], [NEXT]: [late] } });
    expect(result.get(DAY)!.items.map(label)).toEqual(['23:30 Launch']);
    expect(result.get(NEXT)!.items[0]).toMatchObject({ time: null, range: '23:30–00:30', day: DAY });
  });

  it('a Meeting note is reached from its meeting, not listed again; one with no meeting stays', () => {
    const objects = [object('m1', 'meeting', 'Sync', DAY), object('m2', 'meeting', 'Coffee', DAY)];
    const result = contents({ objects, occurrences: { [DAY]: [occ('Sync', at(DAY, 10), at(DAY, 11))] } }).get(DAY)!.items;
    expect(result.map(label)).toEqual(['10:00 Sync', 'Coffee']);
    expect(result[0]).toMatchObject({ hasNote: true });
  });

  it('a Daily note is a mark on its day, never an item', () => {
    const result = contents({ objects: [object('d', 'daily', DAY)] });
    expect(result.get(DAY)).toEqual({ items: [], hasNote: true });
    expect(result.get(NEXT)).toEqual({ items: [], hasNote: false });
  });

  it('a done to-do goes, unless ticked in this visit: then it keeps its place', () => {
    const tasks = [todo('First', DAY, { state: 'done' }), todo('Second', DAY)];
    expect(on(DAY, { tasks })).toEqual(['[open] Second']);
    expect(on(DAY, { tasks, ticked: new Set(['First']) })).toEqual(['[done] First', '[open] Second']);
  });

  it('a Task object is one row with its box, on every day a date of its puts it, and stays when done, after the open ones', () => {
    const objects = [object('t1', 'task', 'File taxes', DAY), object('t2', 'task', 'Book flights', DAY)];
    const tasks = [
      todo('File taxes', DAY, { taskId: 'obj:t1', objectId: 't1', kind: 'object', state: 'done' }),
      todo('Book flights', DAY, { taskId: 'obj:t2', objectId: 't2', kind: 'object' }),
    ];
    expect(on(DAY, { objects, tasks })).toEqual(['[open] Book flights', '[done] File taxes']);
    // Dragged to the next day, before the move is saved: the row follows the object, not the day the task still has.
    const moved = [{ ...objects[0], properties: { date: NEXT } }, objects[1]];
    expect(on(NEXT, { objects: moved, tasks })).toEqual(['[done] File taxes']);
    expect(on(DAY, { objects: moved, tasks })).toEqual(['[open] Book flights']);
  });
});
