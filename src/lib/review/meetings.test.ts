import { describe, expect, it } from 'vitest';
import type { AnnotoObject, ObjectType } from '../../types/domain';
import type { Occurrence } from '../calendar/types';
import { EMPTY_MEMORY } from '../calendar/meetingPeople';
import { peopleMet, weekMeetings, type MeetingInputs } from './meetings';

const DAYS = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'];
const local = (day: string, h: number, m = 0) => {
  const [y, mo, d] = day.split('-').map(Number);
  return new Date(y, mo - 1, d, h, m).toISOString();
};

const meetingType: ObjectType = {
  id: 'meeting', name: 'Meeting', icon: 'calendar', color: 'teal', isBuiltin: false,
  properties: [{ id: 'date', name: 'Date', kind: 'date' }, { id: 'people', name: 'People', kind: 'object' }],
  createdAt: '', updatedAt: '',
};
const personType: ObjectType = { id: 'person', name: 'Person', icon: 'user', color: 'violet', isBuiltin: false, properties: [], createdAt: '', updatedAt: '' };
const types = [meetingType, personType];

const obj = (id: string, typeId: string, title: string, properties: Record<string, unknown> | null = null): AnnotoObject => ({
  id, typeId, title, properties, inbox: false, createdAt: '2026-11-01T10:00:00.000Z', updatedAt: '2026-11-01T10:00:00.000Z',
});
const ines = obj('ines', 'person', 'Ines Park');
const noor = obj('noor', 'person', 'Noor Haddad');

const occ = (key: string, day: string, h: number, title: string, extra: Partial<Occurrence> = {}): Occurrence => ({
  key, calendarId: 'work', start: local(day, h), end: local(day, h + 1), allDay: false, title, location: null, description: null, attendees: [], videoUrl: null, ...extra,
});
/** What makes it a meeting: no people, but a call. */
const CALL: Partial<Occurrence> = { videoUrl: 'https://meet.example.com/x' };

const inputs = (extra: Partial<MeetingInputs>): MeetingInputs => ({
  days: DAYS, occurrences: {}, calendars: [{ id: 'work', name: 'Work', color: 'blue', host: 'example.com', address: null }],
  objects: [ines, noor], types, links: {}, memory: EMPTY_MEMORY, self: new Set(), now: new Date(local('2026-12-04', 12)), ...extra,
});

describe('the week’s meetings', () => {
  it('lists meetings that have begun, in order, with their note; events, all-day, later and unlisted ones stay out', () => {
    const note = obj('n-sync', 'meeting', 'Design sync', { date: '2026-12-01', people: ['ines'] });
    const occurrences = {
      '2026-12-01': [occ('sync', '2026-12-01', 10, 'Design sync'), occ('offsite', '2026-12-01', 0, 'Offsite', { allDay: true })],
      '2026-12-02': [occ('other', '2026-12-02', 9, 'Hidden calendar', { ...CALL, calendarId: 'gone' })],
      '2026-12-04': [occ('call', '2026-12-04', 9, 'Call', CALL), occ('lunch', '2026-12-04', 11, 'Lunch'), occ('later', '2026-12-04', 15, 'Later today', CALL)],
    };
    const meetings = weekMeetings(inputs({ occurrences, objects: [ines, noor, note], links: { sync: 'n-sync' } }));
    expect(meetings.map((m) => [m.title, m.day, m.noteId, m.people])).toEqual([
      ['Design sync', '2026-12-01', 'n-sync', ['ines']],
      ['Call', '2026-12-04', null, []],
    ]);
    expect(meetings[0].time).toMatch(/^10:00–11:00$/);
  });

  it('counts a meeting that spans two days once', () => {
    const late = occ('late', '2026-12-01', 23, 'Late call', CALL);
    const meetings = weekMeetings(inputs({ occurrences: { '2026-12-01': [late], '2026-12-02': [late] } }));
    expect(meetings).toHaveLength(1);
  });

  it('adds the week’s Meeting notes no calendar holds, up to today', () => {
    const byHand = obj('n-hall', 'meeting', 'Hallway chat', { date: '2026-12-03', people: ['noor', 'not-a-person'] });
    const tomorrow = obj('n-later', 'meeting', 'Tomorrow', { date: '2026-12-05' });
    const lastWeek = obj('n-old', 'meeting', 'Old', { date: '2026-11-27' });
    const meetings = weekMeetings(inputs({ objects: [ines, noor, byHand, tomorrow, lastWeek] }));
    expect(meetings.map((m) => [m.title, m.time, m.people])).toEqual([['Hallway chat', null, ['noor']]]);
  });

  it('names the attendees Annoto is sure about, never the person themself', () => {
    const attendees = [
      { name: 'Ines Park', email: 'ines@example.com' },
      { name: 'Noor', email: 'noor@example.com' }, // a first name alone is a doubt, not a match
      { name: 'Me', email: 'Me@Example.com' },
    ];
    const memory = { ...EMPTY_MEMORY, is: { 'me@example.com': 'noor' } };
    const occurrences = { '2026-12-02': [occ('1on1', '2026-12-02', 9, '1:1', { attendees })] };
    const [meeting] = weekMeetings(inputs({ occurrences, memory, self: new Set(['me@example.com']) }));
    expect(meeting.people).toEqual(['ines']);
  });
});

describe('people met', () => {
  it('ranks people by the meetings they were in, then by name', () => {
    const at = { key: '', day: '', time: null, title: '', noteId: null };
    const met = peopleMet([{ ...at, people: ['noor'] }, { ...at, people: ['ines', 'noor'] }, { ...at, people: ['ines'] }, { ...at, people: ['zed'] }], [ines, noor, obj('zed', 'person', 'Zed')]);
    expect(met).toEqual([{ personId: 'ines', meetings: 2 }, { personId: 'noor', meetings: 2 }, { personId: 'zed', meetings: 1 }]);
  });
});
