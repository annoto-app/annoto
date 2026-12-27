import { describe, it, expect } from 'vitest';
import { byTopic, namedIn, suggestTopic, topicIndex, topicOf, underTopic } from './topics';
import type { AnnotoObject, ObjectType } from '../../types/domain';
import type { TaskItem } from './types';

const DAILY = 'daily'; const PROJECT = 'project'; const PERSON = 'person'; const PAGE = 'page'; const MEETING = 'meeting';
const types = [
  { id: PROJECT, name: 'Project', properties: [{ id: 's', name: 'Status', kind: 'label', choices: ['Todo', 'Doing', 'Done'] }] },
  ...[PERSON, DAILY, PAGE, MEETING].map((id) => ({ id, name: id, properties: [] })),
] as unknown as ObjectType[];
const obj = (id: string, typeId: string, title: string, properties: object | null = null) => ({ id, typeId, title, properties, inbox: false, createdAt: '', updatedAt: '' }) as unknown as AnnotoObject;
const indexOf = (...objects: AnnotoObject[]) => topicIndex({ objects, objectTypes: types, dailyTypeId: DAILY, meetingTypeId: MEETING, personTypeId: PERSON });
const index = indexOf(
  obj('web', PROJECT, 'Website relaunch'), obj('kitchen', PROJECT, 'Kitchen renovation'), obj('old', PROJECT, 'Warehouse move', { s: 'Done' }),
  obj('ada', PERSON, 'Ada Lovelace'), obj('notes', PAGE, 'Notes'), obj('offsite', PAGE, 'Ideas for the offsite'), obj('retro', MEETING, 'Supplier call'),
);
const todo = (text: string, extra: Partial<TaskItem> = {}): TaskItem => ({ taskId: text, objectId: 'd', text, state: 'open', date: '2026-12-01', kind: 'todo', sourceTitle: '2026-12-01', sourceTypeId: DAILY, ...extra });
const over = (text: string, links: string[] = []): Partial<TaskItem> => ({ context: { links: [], over: { text, links } } });
const topic = (text: string, extra?: Partial<TaskItem>) => topicOf(todo(text, extra), index);

describe('topicOf', () => {
  it('is the note a to-do is written in, whatever its words say', () => {
    expect(topic('Ask Ada for the hero copy', { objectId: 'kitchen', sourceTypeId: PROJECT })).toBe('kitchen');
  });

  it('is what a Daily to-do names: a whole title, a first name, any case', () => {
    expect(topic('Fix the footer of the website relaunch')).toBe('web');
    expect(topic('Ask Ada for the icons')).toBe('ada');
  });

  it('is what the heading or the line over it names, when its own words name nothing', () => {
    expect(topic('Fix the footer', over('Website relaunch'))).toBe('web');
    expect(topic('Ask Ada for the icons', over('Website relaunch'))).toBe('ada');
    expect(topic('Buy stamps', over('Focus'))).toBeNull();
  });

  it('is the one open project a telling word of its title points to', () => {
    expect(topic('Measure the kitchen window')).toBe('kitchen');
    expect(topic('Lock the warehouse')).toBeNull(); // that project is done
    expect(topic('Kitchen: buy a lamp')).toBeNull(); // the first word is the verb as a rule
    const two = indexOf(obj('a', PROJECT, 'Kitchen renovation'), obj('b', PROJECT, 'Kitchen garden'));
    expect(topicOf(todo('Measure the kitchen window'), two)).toBeNull();
  });

  it('is the note a link says, also one a name alone would not find, and a project before the rest', () => {
    const links = (...ids: string[]): Partial<TaskItem> => ({ context: { links: ids, over: { text: '', links: [] } } });
    expect(topic('Tidy up · Notes', links('notes'))).toBe('notes');
    expect(topic('Fix the footer', over('Notes:', ['notes']))).toBe('notes');
    expect(topic('Ask Ada about the footer', links('ada', 'web'))).toBe('web');
    expect(topic('Buy stamps', links('deleted'))).toBeNull();
  });

  it('does not let a page with a one-word title claim every to-do that says the word', () => {
    expect(topic('Tidy my notes')).toBeNull();
    expect(namedIn('Read the ideas for the offsite', index)).toEqual(['offsite']);
  });
});

describe('suggestTopic', () => {
  it('points to a page by a telling word of its title, and never to a meeting or a person', () => {
    expect(topic('Book train tickets for the offsite')).toBeNull();
    expect(suggestTopic(todo('Book train tickets for the offsite'), index)).toBe('offsite');
    expect(suggestTopic(todo('Find a new supplier'), index)).toBeNull();
    expect(suggestTopic(todo('Buy stamps'), index)).toBeNull();
  });
});

describe('grouping', () => {
  it('puts projects first, then the topic with the most, and keeps the rest apart', () => {
    const tasks = [todo('Buy stamps'), todo('Ask Ada'), todo('Thank Ada'), todo('Measure the kitchen window')];
    const { groups, loose } = byTopic(tasks, index);
    expect(groups.map((g) => [g.topicId, g.tasks.length])).toEqual([['kitchen', 1], ['ada', 2]]);
    expect(loose.map((t) => t.text)).toEqual(['Buy stamps']);
  });

  it('keeps a Task object on its own out of the groups, and in one with to-dos of its own', () => {
    const itself = (id: string) => todo(id, { objectId: id, kind: 'object', sourceTypeId: PROJECT });
    const { groups, single } = byTopic([itself('web'), itself('kitchen'), todo('Measure the kitchen window')], index);
    expect(groups.map((g) => [g.topicId, g.tasks.length])).toEqual([['kitchen', 2]]);
    expect(single.map((t) => t.taskId)).toEqual(['web']);
  });
});

describe('underTopic', () => {
  it('leaves out only the link that filed it, never words the person wrote', () => {
    expect(underTopic('Buy tiles · Kitchen renovation', 'Kitchen renovation')).toBe('Buy tiles');
    expect(underTopic('Call Ada', 'Ada')).toBe('Call Ada');
    expect(underTopic('Plan the Website relaunch', 'Website relaunch')).toBe('Plan the Website relaunch');
    expect(underTopic(' · Ada', 'Ada')).toBe(' · Ada');
  });
});
