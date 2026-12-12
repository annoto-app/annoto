import { describe, expect, it } from 'vitest';
import type { AnnotoObject, ObjectType } from '../../types/domain';
import type { TaskItem } from '../tasks/types';
import { colorMap, dueFilter, groupColor, groupsOf, groupTasks, matches, type GroupContext } from './groups';

const TODAY = '2026-12-10'; // a Thursday: this week runs to Sunday the 13th

const type = (id: string, name: string, color: string | null = null, properties: ObjectType['properties'] = []): ObjectType =>
  ({ id, name, icon: null, color, isBuiltin: false, properties, createdAt: '', updatedAt: '' });
const obj = (id: string, typeId: string, title: string, properties: Record<string, unknown> | null = null): AnnotoObject =>
  ({ id, typeId, title, properties, inbox: false, createdAt: '', updatedAt: '' });

const types = [
  type('page', 'Page', 'slate'),
  type('project', 'Project', 'orange'),
  type('person', 'Person', 'violet'),
  type('meeting', 'Meeting', 'teal', [{ id: 'with', name: 'People', kind: 'object' }, { id: 'for', name: 'Project', kind: 'object' }]),
];
const objects = [
  obj('launch', 'project', 'Launch'),
  obj('garden', 'project', 'Garden'),
  obj('ada', 'person', 'Ada Lovelace'),
  obj('sam', 'person', 'Sam Lee'),
  obj('notes', 'page', 'Notes'),
  obj('sync', 'meeting', 'Weekly sync', { with: ['sam'], for: ['garden'] }),
];
const ctx: GroupContext = {
  today: TODAY,
  objectsById: new Map(objects.map((o) => [o.id, o])),
  typesById: new Map(types.map((t) => [t.id, t])),
  tagsOf: new Map([['notes', ['work', 'home']]]),
  tags: [{ id: 't1', name: 'work', color: 'green', createdAt: '' }, { id: 't2', name: 'home', color: null, createdAt: '' }],
  projectTypeId: 'project',
  personTypeId: 'person',
};
const task = (over: Partial<TaskItem>): TaskItem => ({
  taskId: 't', objectId: 'notes', text: 'Write', state: 'open', date: null, kind: 'todo', sourceTitle: 'Notes', sourceTypeId: 'page', links: [], ...over,
});
const names = (t: TaskItem, by: Parameters<typeof groupsOf>[1]) => groupsOf(t, by, ctx).map((g) => g.name);

describe('groupsOf', () => {
  it('by due date: overdue, today, this week (to Sunday), later, no date', () => {
    expect(['2026-12-09', TODAY, '2026-12-13', '2026-12-14', null].map((date) => names(task({ date }), 'due')[0]))
      .toEqual(['Overdue', 'Today', 'This week', 'Later', 'No date']);
  });

  it('by project: the projects it links to, else its note when it is one, else the projects its note points to', () => {
    expect(names(task({ links: ['launch', 'ada'] }), 'project')).toEqual(['Launch']);
    expect(names(task({ objectId: 'launch', sourceTypeId: 'project' }), 'project')).toEqual(['Launch']);
    expect(names(task({ objectId: 'sync', sourceTypeId: 'meeting' }), 'project')).toEqual(['Garden']);
    expect(names(task({}), 'project')).toEqual(['No project']);
  });

  it('by person: the people it links to, else the people of its note', () => {
    expect(names(task({ links: ['ada', 'sam'] }), 'person')).toEqual(['Ada Lovelace', 'Sam Lee']);
    expect(names(task({ objectId: 'sync', sourceTypeId: 'meeting' }), 'person')).toEqual(['Sam Lee']);
    expect(names(task({}), 'person')).toEqual(['No one']);
  });

  it('by link: the objects it links to, else the note it lives in', () => {
    expect(names(task({ links: ['ada', 'gone'] }), 'link')).toEqual(['Ada Lovelace']);
    expect(names(task({}), 'link')).toEqual(['Notes']);
  });

  it('by tag: its note\'s tags, with their colour when they have one', () => {
    const refs = groupsOf(task({}), 'tag', ctx);
    expect(refs.map((g) => [g.name, g.color])).toEqual([['#home', undefined], ['#work', 'green']]);
    expect(names(task({ objectId: 'launch' }), 'tag')).toEqual(['No tag']);
  });

  it('by type: its note\'s type, in the type\'s colour; none: one group', () => {
    expect(groupsOf(task({ sourceTypeId: 'meeting' }), 'type', ctx)).toEqual([{ key: 'type:meeting', name: 'Meeting', color: 'teal' }]);
    expect(names(task({}), 'none')).toEqual(['All to-dos']);
  });

  it('gives a block its first group\'s colour', () => {
    const late = task({ date: '2026-12-01' });
    expect(groupColor(late, 'due', ctx, colorMap(groupsOf(late, 'due', ctx)))).toBe('red');
  });

  it('with no groups, gives each block its note\'s type colour', () => {
    const page = task({});
    const meeting = task({ objectId: 'sync', sourceTypeId: 'meeting' });
    const colors = colorMap([page, meeting].flatMap((t) => groupsOf(t, 'none', ctx)));
    expect([groupColor(page, 'none', ctx, colors), groupColor(meeting, 'none', ctx, colors)]).toEqual(['slate', 'teal']);
  });
});

describe('colorMap', () => {
  it('keeps a group\'s own colour and gives the others one nobody has, never slate or indigo', () => {
    const colors = colorMap([
      { key: 'tag:work', name: '#work', color: 'green' },
      { key: 'project:b', name: 'B', color: undefined },
      { key: 'project:a', name: 'A', color: undefined },
      { key: 'project:a', name: 'A', color: undefined },
    ]);
    expect(colors.get('tag:work')).toBe('green');
    const given = [colors.get('project:a'), colors.get('project:b')];
    expect(new Set([...given, 'green']).size).toBe(3);
    expect(given).not.toContain('slate');
    expect(given).not.toContain('indigo');
  });

  it('gives the same groups the same colours whatever their order, and repeats past the palette', () => {
    const refs = Array.from({ length: 12 }, (_, i) => ({ key: `link:${String(i).padStart(2, '0')}`, name: `${i}`, color: undefined }));
    const a = colorMap(refs);
    const b = colorMap([...refs].reverse());
    expect([...a.entries()].sort()).toEqual([...b.entries()].sort());
    expect(new Set(a.values()).size).toBe(8);
  });
});

describe('groupTasks', () => {
  it('groups the list, adds the time planned in view, and keeps a group that only has planned to-dos', () => {
    const toPlan = [task({ taskId: 'a', date: '2026-12-01' }), task({ taskId: 'b', date: null }), task({ taskId: 'c', date: '2026-12-02' })];
    const planned = [
      { task: task({ taskId: 'p', date: TODAY, time: '09:00' }), day: TODAY, start: 540, duration: 45 },
      { task: task({ taskId: 'q', date: TODAY, time: '11:00' }), day: TODAY, start: 660, duration: 30 },
    ];
    const groups = groupTasks(toPlan, planned, 'due', ctx, new Map());
    expect(groups.map((g) => [g.name, g.tasks.map((t) => t.taskId), g.planned])).toEqual([
      ['Overdue', ['a', 'c'], 0],
      ['Today', [], 75],
      ['No date', ['b'], 0],
    ]);
  });

  it('puts a to-do in each of its groups, by name, the "No …" group last', () => {
    const groups = groupTasks([task({ taskId: 'a', links: ['sam', 'ada'] }), task({ taskId: 'b' })], [], 'person', ctx, new Map());
    expect(groups.map((g) => [g.name, g.tasks.map((t) => t.taskId)])).toEqual([['Ada Lovelace', ['a']], ['Sam Lee', ['a']], ['No one', ['b']]]);
  });
});

describe('filters', () => {
  it('matches every word in the to-do, its note or its groups', () => {
    const t = task({ text: 'Send the deck', sourceTitle: 'Launch plan' });
    expect(matches(t, [{ key: 'k', name: '#work', color: undefined }], 'deck launch')).toBe(true);
    expect(matches(t, [{ key: 'k', name: '#work', color: undefined }], 'WORK')).toBe(true);
    expect(matches(t, [], 'deck garden')).toBe(false);
    expect(matches(t, [], '  ')).toBe(true);
  });

  it('keeps what is due by the last day in view, late, or undated', () => {
    const late = task({ date: '2026-12-01' });
    const soon = task({ date: '2026-12-12' });
    const later = task({ date: '2026-12-20' });
    const none = task({ date: null });
    const keep = (f: Parameters<typeof dueFilter>[1]) => [late, soon, later, none].map((t) => dueFilter(t, f, TODAY, '2026-12-12'));
    expect(keep('all')).toEqual([true, true, true, true]);
    expect(keep('by')).toEqual([true, true, false, false]);
    expect(keep('late')).toEqual([true, false, false, false]);
    expect(keep('undated')).toEqual([false, false, false, true]);
  });
});
