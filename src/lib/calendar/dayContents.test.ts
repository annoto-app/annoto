import { describe, expect, it } from 'vitest';
import type { AnnotoObject, ObjectType } from '../../types/domain';
import type { TaskItem } from '../tasks/types';
import { objectsByDay } from '../date/calendar';
import type { CalendarView } from './client';
import { dayContents, monthLines, type CalendarInput, type CalendarItem } from './dayContents';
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
  'occ' in i ? `${i.time ?? 'all day'} ${i.occ.title}` : i.kind === 'todo' ? `[${i.task.state}] ${i.task.text}` : i.kind === 'daily' ? 'Daily note' : i.object.title;
const on = (day: string, input: Partial<CalendarInput>) => contents(input).get(day)!.map(label);

describe('dayContents', () => {
  it('lists all-day events, the rest by time from every calendar, objects, the Daily note, then to-dos, timed ones first', () => {
    const input = {
      occurrences: { [DAY]: [
        occ('Review', at(DAY, 17), at(DAY, 18)),
        occ('Dentist', at(DAY, 9, 30), at(DAY, 10), { calendarId: 'home' }),
        occ('Fair', DAY, NEXT, { allDay: true }),
      ] },
      objects: [object('d', 'daily', DAY), object('b', 'book', 'Dune', DAY)],
      tasks: [todo('Buy milk', DAY), todo('Call Ada', DAY, { time: '09:00' }), todo('No date', null), todo('Another day', '2026-12-20')],
    };
    expect(on(DAY, input)).toEqual(['all day Fair', '09:30 Dentist', '17:00 Review', 'Dune', 'Daily note', '[open] Call Ada', '[open] Buy milk']);
    expect(on(NEXT, input)).toEqual([]);
  });

  it('is a meeting with people, a call or a Meeting note, in the Meeting type\'s color; anything else is an event, in its calendar\'s', () => {
    const types = TYPES.map((t) => (t.id === 'meeting' ? { ...t, color: 'teal' } : t));
    const input: Partial<CalendarInput> = {
      types, objects: [object('m', 'meeting', 'Kickoff', DAY)],
      occurrences: { [DAY]: [
        occ('Offsite', DAY, NEXT, { allDay: true, attendees: [{ name: 'Sam Lee', email: null }] }),
        occ('One to one', at(DAY, 9), at(DAY, 10), { attendees: [{ name: 'Sam Lee', email: null }] }),
        occ('Planning', at(DAY, 10), at(DAY, 11), { videoUrl: 'https://meet.example.com/x' }),
        occ('Kickoff', at(DAY, 11), at(DAY, 12)),
        occ('Choir', at(DAY, 19), at(DAY, 20), { calendarId: 'home' }),
      ] },
    };
    const seen = (i: Partial<CalendarInput>) => contents(i).get(DAY)!.flatMap((x) => ('occ' in x ? [[x.occ.title, x.kind, x.color]] : []));
    expect(seen(input)).toEqual([['Offsite', 'event', 'blue'], ['One to one', 'meeting', 'teal'], ['Planning', 'meeting', 'teal'], ['Kickoff', 'meeting', 'teal'], ['Choir', 'event', 'green']]);
    // Without a Meeting type there is only the calendar's color to take.
    expect(seen({ ...input, types: [], objects: [] })[1]).toEqual(['One to one', 'meeting', 'blue']);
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
    expect(result.get(DAY)!.map(label)).toEqual(['23:30 Launch']);
    expect(result.get(NEXT)![0]).toMatchObject({ time: null, range: '23:30–00:30', day: DAY });
  });

  it('a Meeting note is reached from its meeting, not listed again; one with no meeting stays', () => {
    const objects = [object('m1', 'meeting', 'Sync', DAY), object('m2', 'meeting', 'Coffee', DAY)];
    const result = contents({ objects, occurrences: { [DAY]: [occ('Sync', at(DAY, 10), at(DAY, 11))] } }).get(DAY)!;
    expect(result.map(label)).toEqual(['10:00 Sync', 'Coffee']);
    expect(result[0]).toMatchObject({ hasNote: true });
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

describe('monthLines', () => {
  const chip = (id: string): CalendarItem => ({ kind: 'object', key: id, object: object(id, 'book', id, DAY) });
  const daily: CalendarItem = { kind: 'daily', key: 'd', object: object('d', 'daily', DAY) };
  const note = (text: string, state: TaskItem['state'] = 'open'): CalendarItem => ({ kind: 'todo', key: text, task: todo(text, DAY, { state }), object: null });
  const taskObject: CalendarItem = { kind: 'todo', key: 't', task: todo('File taxes', DAY), object: object('t', 'task', 'File taxes', DAY) };
  const read = (items: CalendarItem[]) => { const { chips, todos, more } = monthLines(items, 4); return [chips.map((c) => c.key), todos.map((t) => t.text), more]; };

  it('puts the to-dos written in notes in one line, open ones only, and the Daily note after every other chip', () => {
    expect(read([chip('a'), daily, taskObject, note('One'), note('Two'), note('Gone', 'done')])).toEqual([['a', 't', 'd'], ['One', 'Two'], 0]);
    expect(read([note('Gone', 'done')])).toEqual([[], [], 0]);
  });

  it('past four lines keeps three and counts the rest, each to-do as one', () => {
    expect(read([chip('a'), chip('b'), chip('c'), daily])).toEqual([['a', 'b', 'c', 'd'], [], 0]);
    expect(read([chip('a'), chip('b'), chip('c'), daily, note('One'), note('Two')])).toEqual([['a', 'b', 'c'], [], 3]);
  });
});
