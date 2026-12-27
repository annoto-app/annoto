import { describe, it, expect } from 'vitest';
import { CLICKUP_PROJECT_PROP, findProjectType, projectsInMotion, workPersonalDef } from './projects';
import { NOW, TODAY, askData, feed, obj, projectData, task, type } from './fixtures';
import type { Activity } from './types';
import { testAccount } from '../ai/testAccount';

const DAILY = type('td', 'Daily Note');
const PROJECT = type('tproj', 'Project', [
  { id: 'wp', name: 'Type', kind: 'label', choices: ['Work', 'Personal'] },
  { id: 'cu', name: CLICKUP_PROJECT_PROP, kind: 'text' },
]);
const MEETING = type('tm', 'Meeting', [{ id: 'date', name: 'Date', kind: 'date' }, { id: 'rel', name: 'Related to', kind: 'object' }]);
const TYPES = [DAILY, PROJECT, MEETING];
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86400e3).toISOString();
const NO_ACTIVITY: Activity = { docUpdatedAt: {}, links: [] };

function run(over: Partial<Parameters<typeof projectsInMotion>[0]>) {
  return projectsInMotion({ objects: [], objectTypes: TYPES, tasks: [], activity: NO_ACTIVITY, feed: [], dailyNoteTypeId: 'td', today: TODAY, now: NOW, ...over });
}

describe('findProjectType / workPersonalDef', () => {
  it('finds the type named Project and its Work/Personal label', () => {
    expect(findProjectType([DAILY, type('x', ' project ')])?.id).toBe('x');
    expect(workPersonalDef(PROJECT)?.id).toBe('wp');
    expect(workPersonalDef(type('p', 'Project', [{ id: 'l', name: 'Stage', kind: 'label', choices: ['Idea', 'Done'] }]))).toBeNull();
  });
});

describe('projectsInMotion', () => {
  it('is in motion when edited within 14 days (properties or document), not after 20', () => {
    const rows = run({
      objects: [obj('fresh', 'tproj', 'Fresh', {}, daysAgo(3)), obj('doc', 'tproj', 'Doc edited', {}, daysAgo(40)), obj('stale', 'tproj', 'Stale', {}, daysAgo(20))],
      activity: { docUpdatedAt: { doc: daysAgo(1) }, links: [] },
    });
    expect(rows.map((r) => r.name)).toEqual(['Doc edited', 'Fresh']);
    expect(rows.find((r) => r.name === 'Fresh')?.signals).toEqual(['edited 3 days ago']);
  });

  it('a linked daily note edited 2 days ago puts it in motion', () => {
    const rows = run({
      objects: [obj('p', 'tproj', 'Taxes', {}, daysAgo(30)), obj('d', 'td', '2026-10-17', {}, daysAgo(2))],
      activity: { docUpdatedAt: {}, links: [{ sourceObjectId: 'd', targetObjectId: 'p' }] },
    });
    expect(rows[0]).toMatchObject({ name: 'Taxes', signals: ['mentioned in daily 2d ago'] });
  });

  it('a meeting relating to it in 5 days gives "Meeting Sat"; today gives "Meeting today"', () => {
    const soon = run({ objects: [obj('p', 'tproj', 'Orion', {}, daysAgo(30)), obj('m', 'tm', 'Demo', { date: '2026-10-24', rel: ['p'] })] });
    expect(soon[0].signals).toEqual(['Meeting Sat']);
    const now = run({ objects: [obj('p', 'tproj', 'Orion', {}, daysAgo(30)), obj('m', 'tm', 'Demo', { date: TODAY, rel: ['p'] })] });
    expect(now[0].signals).toEqual(['Meeting today']);
  });

  it('open tasks keep it in motion; overdue lead; at most three signals', () => {
    const rows = run({
      objects: [obj('p', 'tproj', 'Orion', {}, daysAgo(1)), obj('m', 'tm', 'Demo', { date: TODAY, rel: ['p'] })],
      tasks: [task('a', 'p', '2026-10-10'), task('b', 'p', null)],
    });
    expect(rows[0]).toMatchObject({ overdue: 1, signals: ['1 overdue', '2 open', 'Meeting today'] });
    const old = run({ objects: [obj('q', 'tproj', 'Old', {}, daysAgo(90))], tasks: [task('c', 'q', null)] });
    expect(old[0].signals).toEqual(['1 open']);
  });

  it('counts task objects the project embeds (promoted todos) as its tasks', () => {
    const rows = run({
      objects: [obj('p', 'tproj', 'Orion', {}, daysAgo(30)), obj('t1', 'ttask', 'Order samples')],
      tasks: [task('obj:t1', 't1', '2026-10-10', { kind: 'object' })],
      activity: { docUpdatedAt: {}, links: [{ sourceObjectId: 'p', targetObjectId: 't1' }] },
    });
    expect(rows[0]).toMatchObject({ name: 'Orion', overdue: 1, signals: ['1 overdue', '1 open'] });
  });

  it('merges a ClickUp project with the same name ignoring case', () => {
    const rows = run({
      objects: [obj('p', 'tproj', ' orion pro ', { wp: 'Work' }, daysAgo(2))],
      feed: [feed('orion-pro', projectData({ openCount: 4, overdueCount: 2 }), { title: 'Orion Pro' })],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ objectId: 'p', group: 'Work', overdue: 2 });
    expect(rows[0].clickup?.externalId).toBe('orion-pro');
    expect(rows[0].signals.slice(0, 2)).toEqual(['2 overdue', '4 open']);
  });

  it('merges by the stored ClickUp project slug', () => {
    const rows = run({
      objects: [obj('p', 'tproj', 'Knob', { [`cu`]: 'orion-pro' }, daysAgo(2))],
      feed: [feed('orion-pro', projectData({ openCount: 1 }), { title: 'Orion Pro' })],
    });
    expect(rows.map((r) => [r.name, r.objectId])).toEqual([['Knob', 'p']]);
  });

  it('ClickUp-only projects are Work; closed ones are ignored', () => {
    const rows = run({ feed: [
      feed('nova', projectData({ openCount: 3 }), { title: 'Nova' }),
      feed('old', projectData(), { title: 'Old', status: 'dismissed', closedAt: daysAgo(1) }),
    ] });
    expect(rows.map((r) => [r.name, r.group, r.objectId])).toEqual([['Nova', 'Work', null]]);
  });

  it('groups Work, Personal, Unsorted; overdue first, then most recent activity', () => {
    const rows = run({
      objects: [
        obj('a', 'tproj', 'Personal recent', { wp: 'Personal' }, daysAgo(1)),
        obj('b', 'tproj', 'Unsorted', {}, daysAgo(1)),
        obj('c', 'tproj', 'Work older', { wp: 'Work' }, daysAgo(5)),
        obj('d', 'tproj', 'Work recent', { wp: 'Work' }, daysAgo(1)),
        obj('e', 'tproj', 'Work overdue', { wp: 'Work' }, daysAgo(9)),
      ],
      tasks: [task('t', 'e', '2026-10-01')],
    });
    expect(rows.map((r) => r.name)).toEqual(['Work overdue', 'Work recent', 'Work older', 'Personal recent', 'Unsorted']);
    expect(rows.map((r) => r.group)).toEqual(['Work', 'Work', 'Work', 'Personal', 'Unsorted']);
  });

  it('without a Project type shows ClickUp projects only; without the label everything is unsorted', () => {
    const noType = projectsInMotion({ objects: [obj('p', 'tproj', 'X', {}, daysAgo(1))], objectTypes: [DAILY], tasks: [], activity: null, feed: [feed('nova', projectData(), { title: 'Nova' })], dailyNoteTypeId: 'td', today: TODAY, now: NOW });
    expect(noType.map((r) => r.name)).toEqual(['Nova']);
    const noLabel = projectsInMotion({ objects: [obj('p', 'tp2', 'X', { wp: 'Work' }, daysAgo(1))], objectTypes: [DAILY, type('tp2', 'Project')], tasks: [], activity: null, feed: [], dailyNoteTypeId: 'td', today: TODAY, now: NOW });
    expect(noLabel.map((r) => r.group)).toEqual(['Unsorted']);
  });

  it("a tracker's project goes under its account's role; the project's own label wins, and may name any role", () => {
    const area = type('tproj', 'Project', [{ id: 'wp', name: 'Area', kind: 'label', choices: ['Work', 'Personal', 'Volunteering', 'Garden'] }]);
    const rows = run({
      accounts: [testAccount({ role: 'Volunteering' }), testAccount({ id: 'p1', role: 'Personal' })],
      objectTypes: [DAILY, area],
      objects: [
        obj('a', 'tproj', 'Orion', { wp: 'Work' }, daysAgo(1)), obj('b', 'tproj', 'Food bank', { wp: 'Volunteering' }, daysAgo(2)),
        obj('c', 'tproj', 'Roses', { wp: 'Garden' }, daysAgo(1)), obj('d', 'tproj', 'Relocation', {}, daysAgo(1)),
      ],
      feed: [
        feed('orion', projectData(), { title: 'Orion' }), feed('nova', projectData(), { title: 'Nova', lastActivityAt: daysAgo(3) }),
        feed('move', projectData(), { title: 'Relocation', source: 'linear@p1' }), feed('far', projectData(), { title: 'Far', source: 'linear@far' }),
      ],
    });
    expect(rows.map((r) => [r.name, r.group])).toEqual([
      ['Orion', 'Work'], ['Far', 'Work'], ['Relocation', 'Personal'], ['Food bank', 'Volunteering'], ['Nova', 'Volunteering'], ['Roses', 'Unsorted'],
    ]);
  });

  it("says what is next: the project's most urgent Annoto task, with one number", () => {
    const rows = run({
      objects: [obj('p', 'tproj', 'Relocation', {}, daysAgo(2))],
      tasks: [task('later', 'p', null, { text: 'Pack books' }), task('late', 'p', '2026-10-10', { text: 'Book the movers' })],
    });
    expect(rows[0].next).toEqual({ key: null, text: 'Book the movers', note: '9d late' });
    expect(rows[0].chip).toEqual({ text: '1 overdue', late: true });
  });

  it("a ClickUp project's next is its top task with its status", () => {
    const orion = feed('orion-pro', projectData({ openCount: 8, overdueCount: 8, topTasks: [{ key: 'APP-2509', title: 'Order samples', status: 'blocked', due: '2026-09-30', url: null }] }), { title: 'Orion Pro' });
    const rows = run({ feed: [orion] });
    expect(rows[0].next).toEqual({ key: 'APP-2509', text: 'Order samples', note: 'blocked' });
    expect(rows[0].chip).toEqual({ text: '8 overdue', late: true });
  });

  it('without tasks the row says its latest activity instead', () => {
    const rows = run({ objects: [obj('p', 'tproj', 'Migrate Data', {}, daysAgo(3))] });
    expect(rows[0]).toMatchObject({ next: null, chip: null, detail: 'edited 3 days ago' });
  });

  it('holds the open asks about each project: by name for Annoto projects, by slug for ClickUp ones', () => {
    const rows = run({
      objects: [obj('p', 'tproj', 'Taxes', {}, daysAgo(60))],
      feed: [
        feed('orion-pro', projectData({ openCount: 3 }), { title: 'Orion Pro' }),
        feed('a1', askData({ projectId: 'orion-pro' }), { who: 'Tom' }),
        feed('a2', askData({ projectName: 'taxes' }), { who: 'Ada' }),
        feed('a3', askData({ projectName: 'Orion Pro' }), { who: 'Sam', status: 'dismissed' }),
        feed('a4', askData(), { who: 'Robin' }),
        // Snoozed until tomorrow: out of sight here too.
        feed('a5', askData({ projectName: 'Orion Pro' }), { who: 'Kim', snoozedUntil: new Date(NOW.getTime() + 3_600_000).toISOString() }),
      ],
    });
    expect(rows.find((r) => r.name === 'Orion Pro')?.waiting.map((a) => a.who)).toEqual(['Tom']);
    // An ask about it is motion enough for a project with no other activity.
    expect(rows.find((r) => r.name === 'Taxes')?.waiting.map((a) => a.who)).toEqual(['Ada']);
  });
});
