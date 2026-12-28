import { describe, expect, it } from 'vitest';
import type { ViewTarget } from '../lib/nav/target';
import { isRoot, startOn, toPage, toPlace, under, type Tabs } from './phoneNav';
import type { Tab } from './useLayoutStore';

const TODAY = '2026-12-28';
const object = (objectId: string): ViewTarget => ({ kind: 'object', objectId });
const tab = (over: Partial<Tab> & Pick<Tab, 'target'>): Tab => ({ id: 'a', back: [], forward: [], ...over });
const one = (over: Partial<Tab> & Pick<Tab, 'target'>): Tabs => ({ tabs: [tab(over)], activeTabId: 'a' });
const front = ({ tabs, activeTabId }: Tabs): Tab => tabs.find((t) => t.id === activeTabId)!;

describe('a page opened on a phone', () => {
  it('lies over the one it was opened from, and Back shows that one again', () => {
    const step = toPage(one({ target: { kind: 'browse' }, place: 'browse' }), object('o1'), TODAY, 'b');
    expect(step.way).toBe('push');
    expect(front(step)).toMatchObject({ place: 'browse', target: object('o1'), back: [{ kind: 'browse' }] });
    expect(under(front(step), TODAY)).toMatchObject({ target: { kind: 'browse' }, back: [] });
  });

  it('keeps the place it was opened from, whatever its kind', () => {
    const step = toPage(one({ target: { kind: 'tasks' }, place: 'tasks' }), object('o1'), TODAY, 'b');
    expect(front(step).place).toBe('tasks');
  });

  it('does nothing when it is the page in front', () => {
    const from = one({ target: object('o1'), back: [{ kind: 'browse' }] });
    expect(toPage(from, object('o1'), TODAY, 'b')).toEqual({ ...from, way: null });
  });

  it('turns to another day without a new page', () => {
    const step = toPage(one({ target: { kind: 'day', date: TODAY }, place: 'today' }), { kind: 'day', date: '2026-12-29' }, TODAY, 'b');
    expect(step.way).toBeNull();
    expect(front(step)).toMatchObject({ target: { kind: 'day', date: '2026-12-29' }, back: [] });
  });

  it('goes back to the list of types when a type asks for it by name', () => {
    const types: ViewTarget = { kind: 'settings', section: 'types' };
    const from = one({ target: { ...types, typeId: 't1' } as ViewTarget, back: [{ kind: 'browse' }, types], place: 'browse' });
    const step = toPage(from, types, TODAY, 'b');
    expect(step.way).toBe('pop');
    expect(front(step)).toMatchObject({ target: types, back: [{ kind: 'browse' }] });
  });

  it('opens a place on its first page when called by name, wherever it was left', () => {
    const from: Tabs = { tabs: [tab({ target: { kind: 'home' }, place: 'home' }), tab({ id: 'b', place: 'tasks', target: object('o1'), back: [{ kind: 'tasks' }] })], activeTabId: 'a' };
    expect(front(toPage(from, { kind: 'tasks' }, TODAY, 'c'))).toMatchObject({ id: 'b', target: { kind: 'tasks' }, back: [] });
  });
});

describe('the places at the bottom', () => {
  const left: Tabs = { tabs: [tab({ target: { kind: 'home' }, place: 'home' }), tab({ id: 'b', place: 'browse', target: object('o1'), back: [{ kind: 'browse' }] })], activeTabId: 'a' };

  it('open as they were left', () => {
    expect(front(toPlace(left, 'browse', TODAY, 'c'))).toMatchObject({ id: 'b', target: object('o1'), back: [{ kind: 'browse' }] });
  });

  it('go back to their first page when chosen again', () => {
    const step = toPlace({ ...left, activeTabId: 'b' }, 'browse', TODAY, 'c');
    expect(step.way).toBe('pop');
    expect(front(step)).toMatchObject({ target: { kind: 'browse' }, back: [] });
  });

  it('skip a page whose object is gone', () => {
    const step = toPlace(left, 'browse', TODAY, 'c', (t) => t.kind !== 'object');
    expect(front(step)).toMatchObject({ target: { kind: 'browse' }, back: [] });
  });

  it('show the day of today, not the one left there yesterday', () => {
    const from: Tabs = { tabs: [...left.tabs, tab({ id: 'd', place: 'today', target: { kind: 'day', date: '2026-12-27' } })], activeTabId: 'a' };
    expect(front(toPlace(from, 'today', TODAY, 'c')).target).toEqual({ kind: 'day', date: TODAY });
  });

  it('start with a tab of their own the first time', () => {
    const step = toPlace(left, 'tasks', TODAY, 'c');
    expect(step.tabs).toHaveLength(3);
    expect(front(step)).toMatchObject({ id: 'c', place: 'tasks', target: { kind: 'tasks' } });
  });
});

describe('the page a phone starts on', () => {
  it('has the first page of its place under it', () => {
    const start = startOn(object('o1'), TODAY, 'a');
    expect(isRoot(start)).toBe(false);
    expect(under(start, TODAY).target).toEqual({ kind: 'browse' });
  });

  it('has nothing under it when it is a first page', () => {
    const start = startOn({ kind: 'day', date: TODAY }, TODAY, 'a');
    expect(isRoot(start)).toBe(true);
    expect(under(start, TODAY)).toBe(start);
  });
});
