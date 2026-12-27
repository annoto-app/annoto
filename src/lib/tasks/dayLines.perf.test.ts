// @vitest-environment node
// A wall-clock check, run alone by `npm run test:perf` (CI too): the day's lines are chosen as today's note opens,
// and Tasks groups what is overdue again on every change to a to-do.
import { expect, it } from 'vitest';
import type { AnnotoObject, ObjectType } from '../../types/domain';
import { addDays } from '../date/day';
import { chooseLines } from './dayLines';
import { byTopic, topicIndex } from './topics';
import type { TaskItem } from './types';

it('stays fast on a big workspace: 5,000 notes, 500 people, 20,000 to-dos open from before', () => {
  const today = '2026-12-16';
  const types = [{ id: 'project', name: 'Project', properties: [{ id: 's', name: 'Status', kind: 'label', choices: ['Todo', 'Done'] }] }, { id: 'page', name: 'Page', properties: [] }, { id: 'person', name: 'Person', properties: [] }] as unknown as ObjectType[];
  const objects = Array.from({ length: 5_500 }, (_, i) => ({ id: `o${i}`, typeId: i < 500 ? 'person' : i < 700 ? 'project' : 'page', title: `Name${i} Subject${i % 900} number`, properties: null, inbox: false, createdAt: '', updatedAt: '' }) as unknown as AnnotoObject);
  const tasks = Array.from({ length: 20_000 }, (_, i): TaskItem => {
    const day = addDays(today, -(i % 900) - 1);
    return { taskId: `t${i}`, objectId: `d${day}`, text: `Write to name${i % 500} about the thing number ${i}`, state: 'open', date: day, kind: 'todo', sourceTitle: day, sourceTypeId: 'daily' };
  });
  const started = performance.now();
  const index = topicIndex({ objects, objectTypes: types, dailyTypeId: 'daily', meetingTypeId: null, personTypeId: 'person' });
  const lines = chooseLines({ tasks, today, index, meetings: [{ title: 'Sync', time: '10:00', personIds: ['o1'] }] });
  byTopic(tasks, index);
  console.info(`${Math.round(performance.now() - started)} ms`);
  expect(lines).toHaveLength(3);
  expect(performance.now() - started).toBeLessThan(1_500);
});
