// @vitest-environment jsdom
import { beforeEach, describe, it, expect } from 'vitest';
import { savedTabs, saveTabs } from './savedTabs';
import type { ViewTarget } from './target';

const TODAY = '2026-12-26';
const home: ViewTarget = { kind: 'home' };
const note: ViewTarget = { kind: 'object', objectId: 'n1' };
const day: ViewTarget = { kind: 'day', date: '2026-12-25' };
const all = () => true;

beforeEach(() => localStorage.clear());

describe('savedTabs', () => {
  it('starts on the Home alone with nothing kept, or nothing readable', () => {
    expect(savedTabs(TODAY, all)).toEqual({ targets: [home], active: 0 });
    localStorage.setItem('annoto-tabs', '{broken');
    expect(savedTabs(TODAY, all)).toEqual({ targets: [home], active: 0 });
  });

  it('comes back the same day to the tab you were on', () => {
    saveTabs({ targets: [home, note, day], active: 1 }, TODAY);
    expect(savedTabs(TODAY, all)).toEqual({ targets: [home, note, day], active: 1 });
  });

  it('the first start of a day is on the Home, the tabs beside it', () => {
    saveTabs({ targets: [note, day], active: 1 }, '2026-12-25');
    expect(savedTabs(TODAY, all)).toEqual({ targets: [home, note, day], active: 0 });
    saveTabs({ targets: [note, home], active: 0 }, '2026-12-25');
    expect(savedTabs(TODAY, all)).toEqual({ targets: [note, home], active: 1 });
  });

  it('leaves out what is gone, and what it does not know', () => {
    const settings: ViewTarget = { kind: 'settings', section: 'export' };
    localStorage.setItem('annoto-tabs', JSON.stringify({ day: TODAY, active: 5, targets: [
      note, { kind: 'type', typeId: 'book' }, { kind: 'planner' }, { kind: 'day', date: '<b>' }, null, settings, { kind: 'settings', section: 'nope' },
    ] }));
    expect(savedTabs(TODAY, (t) => t.kind !== 'object')).toEqual({ targets: [settings, { kind: 'settings', section: undefined }], active: 0 });
    saveTabs({ targets: [note], active: 0 }, TODAY);
    expect(savedTabs(TODAY, () => false)).toEqual({ targets: [home], active: 0 });
  });
});
