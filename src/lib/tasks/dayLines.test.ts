import { describe, it, expect } from 'vitest';
import { chooseLines, liveLines, type ChooseRequest } from './dayLines';
import { topicIndex } from './topics';
import type { AnnotoObject, ObjectType } from '../../types/domain';
import type { TaskItem } from './types';

const DAILY = 'daily'; const TODAY = '2026-12-16'; const YESTERDAY = '2026-12-15';
const types = [
  { id: 'project', name: 'Project', properties: [{ id: 's', name: 'Status', kind: 'label', choices: ['Todo', 'Doing', 'Done'] }] },
  { id: 'person', name: 'Person', properties: [] }, { id: DAILY, name: 'Daily Note', properties: [] },
] as unknown as ObjectType[];
const obj = (id: string, typeId: string, title: string) => ({ id, typeId, title, properties: null, inbox: false, createdAt: '', updatedAt: '' }) as unknown as AnnotoObject;
const index = topicIndex({ objects: [obj('web', 'project', 'Website relaunch'), obj('ada', 'person', 'Ada Lovelace')], objectTypes: types, dailyTypeId: DAILY, meetingTypeId: null, personTypeId: 'person' });
const todo = (text: string, day: string, extra: Partial<TaskItem> = {}): TaskItem => ({ taskId: text, objectId: `d-${day}`, text, state: 'open', date: day, kind: 'todo', sourceTitle: day, sourceTypeId: DAILY, ...extra });
const chosen = (tasks: TaskItem[], extra: Partial<ChooseRequest> = {}) => chooseLines({ tasks, today: TODAY, index, meetings: [], ...extra });
const sync = { title: 'Design sync', time: '10:00', personIds: ['ada'] };

describe('chooseLines', () => {
  it('takes three, the latest to slip first', () => {
    expect(chosen([todo('a', '2026-10-01'), todo('b', YESTERDAY), todo('c', '2026-12-01'), todo('d', '2026-12-10')])).toEqual(['b', 'd', 'c']);
  });

  it('puts what is in progress and what is about a meeting today before what slipped last', () => {
    const tasks = [todo('a', YESTERDAY), todo('b', '2026-12-14'), todo('c', '2026-12-13'), todo('Ask Ada', '2026-10-01'), todo('Half done', '2026-09-01', { state: 'doing' })];
    expect(chosen(tasks, { meetings: [sync] })).toEqual(['Half done', 'Ask Ada', 'a']);
    expect(chosen([...tasks, todo('Website relaunch copy', '2026-08-01')], { meetings: [{ title: 'Website relaunch review', time: '09:00', personIds: [] }] })).toContain('Website relaunch copy');
  });

  it('takes one a topic', () => {
    expect(chosen([todo('Write to Ada', '2026-12-14'), todo('Call Ada', YESTERDAY), todo('Buy stamps', '2026-10-01')])).toEqual(['Call Ada', 'Buy stamps']);
  });

  it('leaves out what is done, undated, for later, or in today’s own note', () => {
    expect(chosen([todo('a', YESTERDAY, { state: 'done' }), todo('b', YESTERDAY, { date: '2026-12-20' }), todo('c', TODAY, { date: YESTERDAY }), todo('d', YESTERDAY, { date: null })])).toEqual([]);
  });
});

describe('liveLines', () => {
  const [ada, left] = [todo('Ask Ada', '2026-10-01'), todo('Left over', YESTERDAY)];
  const picked = chosen([ada, left], { meetings: [sync] });
  const live = (tasks: TaskItem[], away: string[] = []) => liveLines(picked, away, tasks, TODAY, index).map((l) => l.task.taskId);

  it('are the ones chosen, the latest to slip first, whatever else is overdue by now', () => {
    expect(live([ada, left, todo('Another', YESTERDAY)])).toEqual(['Left over', 'Ask Ada']);
  });

  it('are each under what they are about by now, also when that changed since the morning', () => {
    const filed = { ...left, context: { links: ['web'], over: { text: '', links: [] } } };
    expect(liveLines(picked, [], [ada, filed], TODAY, index).map((l) => l.topicId)).toEqual(['web', 'ada']);
  });

  it('lose one that is done, moved to today or sent away, and nothing takes its place', () => {
    expect(live([ada, { ...left, state: 'done' }])).toEqual(['Ask Ada']);
    expect(live([ada, { ...left, date: TODAY }])).toEqual(['Ask Ada']);
    expect(live([ada, left], ['Ask Ada'])).toEqual(['Left over']);
  });
});
