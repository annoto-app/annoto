import { describe, it, expect } from 'vitest';
import { todayAgenda } from './agenda';
import { TODAY, obj, task, type } from './fixtures';

const DAILY = type('td', 'Daily Note');
const PERSON = type('tp', 'Person');
const PROJECT = type('tproj', 'Project');
const MEETING = type('tm', 'Meeting', [
  { id: 'date', name: 'Date', kind: 'date' },
  { id: 'people', name: 'People', kind: 'object' },
  { id: 'rel', name: 'Related to', kind: 'object' },
]);
const TYPES = [DAILY, PERSON, PROJECT, MEETING];

describe('todayAgenda', () => {
  it("lists today's dated objects, not daily notes, with the names of related Persons", () => {
    const objects = [
      obj('p1', 'tp', 'Tom'),
      obj('proj1', 'tproj', 'Orion'),
      obj('m1', 'tm', 'Orion demo', { date: TODAY, people: ['p1'], rel: ['proj1'] }),
      obj('m2', 'tm', 'Tomorrow', { date: '2026-10-20' }),
      obj('d1', 'td', TODAY),
    ];
    const agenda = todayAgenda(objects, TYPES, 'td', TODAY);
    expect(agenda.map((e) => e.object.id)).toEqual(['m1']);
    expect(agenda[0].people).toEqual(['Tom']);
  });

  it('ignores relations to missing objects', () => {
    const agenda = todayAgenda([obj('m1', 'tm', 'Call', { date: TODAY, people: ['gone'] })], TYPES, 'td', TODAY);
    expect(agenda[0].people).toEqual([]);
  });

  it('leaves out task objects, which Today already lists as tasks', () => {
    const TASK = type('tt', 'Task', [{ id: 'deadline', name: 'Deadline', kind: 'date' }]);
    const objects = [obj('t1', 'tt', 'Send invoice', { deadline: TODAY }), obj('m1', 'tm', 'Demo', { date: TODAY })];
    const agenda = todayAgenda(objects, [...TYPES, TASK], 'td', TODAY, [task('obj:t1', 't1', TODAY, { kind: 'object' })]);
    expect(agenda.map((e) => e.object.id)).toEqual(['m1']);
  });
});

