import { describe, it, expect } from 'vitest';
import { createLayoutStore, activeTarget, activeTab, HISTORY_LIMIT } from './useLayoutStore';
import type { ViewTarget } from '../lib/nav/target';

const obj = (id: string): ViewTarget => ({ kind: 'object', objectId: id });

describe('useLayoutStore', () => {
  it('inits with one Home tab that is active', () => {
    const s = createLayoutStore().getState();
    expect(s.tabs).toHaveLength(1);
    expect(s.tabs[0].target).toEqual({ kind: 'home' });
    expect(s.activeTabId).toBe(s.tabs[0].id);
    expect(activeTarget(s)).toEqual({ kind: 'home' });
  });

  it('honors a custom initial target', () => {
    const s = createLayoutStore(obj('a')).getState();
    expect(activeTarget(s)).toEqual(obj('a'));
  });

  it('openTarget replaces the active tab in place', () => {
    const store = createLayoutStore();
    store.getState().openTarget(obj('a'));
    const s = store.getState();
    expect(s.tabs).toHaveLength(1);
    expect(activeTarget(s)).toEqual(obj('a'));
  });

  it('openTarget dedupes by targetKey → selects the existing tab', () => {
    const store = createLayoutStore();
    store.getState().openInNewTab(obj('a'));
    store.getState().openInNewTab(obj('b')); // active = b
    store.getState().openTarget(obj('a'));    // a already open → select it, no new tab
    const s = store.getState();
    expect(s.tabs).toHaveLength(3); // home, a, b
    expect(activeTarget(s)).toEqual(obj('a'));
  });

  it('opening Settings at another section moves its one tab there', () => {
    const store = createLayoutStore({ kind: 'settings', section: 'general' });
    store.getState().openInNewTab(obj('a'));
    store.getState().openTarget({ kind: 'settings', section: 'ai' });
    const s = store.getState();
    expect(s.tabs).toHaveLength(2);
    expect(activeTarget(s)).toEqual({ kind: 'settings', section: 'ai' });
  });

  it('openInNewTab pushes + activates; dedupes when already open', () => {
    const store = createLayoutStore();
    store.getState().openInNewTab(obj('a'));
    expect(store.getState().tabs).toHaveLength(2);
    expect(activeTarget(store.getState())).toEqual(obj('a'));
    store.getState().openInNewTab(obj('a')); // dedupe
    expect(store.getState().tabs).toHaveLength(2);
  });

  it('openInNewTab on an open Settings tab moves it to the new place', () => {
    const store = createLayoutStore();
    store.getState().openInNewTab({ kind: 'settings', section: 'ai' });
    store.getState().openInNewTab({ kind: 'settings', section: 'types', typeId: 'ty1', templateId: 'tp1' });
    expect(store.getState().tabs).toHaveLength(2);
    expect(activeTarget(store.getState())).toEqual({ kind: 'settings', section: 'types', typeId: 'ty1', templateId: 'tp1' });
  });

  it('closeTab on the active tab focuses the right neighbor, else left', () => {
    const store = createLayoutStore();          // [home]
    store.getState().openInNewTab(obj('a'));     // [home, a]
    store.getState().openInNewTab(obj('b'));     // [home, a, b] active=b
    store.getState().selectTab(store.getState().tabs[1].id); // active=a
    store.getState().closeTab(store.getState().tabs[1].id);  // close a → right neighbor b
    expect(activeTarget(store.getState())).toEqual(obj('b'));
    // close active b (now last) → left neighbor home
    store.getState().closeTab(store.getState().activeTabId);
    expect(activeTarget(store.getState())).toEqual({ kind: 'home' });
  });

  it('closing a non-active tab keeps the current active', () => {
    const store = createLayoutStore();
    store.getState().openInNewTab(obj('a'));  // [home, a] active=a
    store.getState().closeTab(store.getState().tabs[0].id); // close home (inactive)
    expect(activeTarget(store.getState())).toEqual(obj('a'));
    expect(store.getState().tabs).toHaveLength(1);
  });

  it('closing the last tab leaves one fresh Home tab', () => {
    const store = createLayoutStore(obj('a'));
    store.getState().closeTab(store.getState().activeTabId);
    const s = store.getState();
    expect(s.tabs).toHaveLength(1);
    expect(activeTarget(s)).toEqual({ kind: 'home' });
  });

  it('selectIndex selects by position; out of range is a no-op', () => {
    const store = createLayoutStore();
    store.getState().openInNewTab(obj('a')); // [home, a]
    store.getState().selectIndex(0);
    expect(activeTarget(store.getState())).toEqual({ kind: 'home' });
    store.getState().selectIndex(9); // out of range
    expect(activeTarget(store.getState())).toEqual({ kind: 'home' });
  });

  it('generates deterministic, unique ids', () => {
    const store = createLayoutStore();
    store.getState().openInNewTab(obj('a'));
    store.getState().openInNewTab(obj('b'));
    const ids = store.getState().tabs.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  describe('back and forward', () => {
    it('Back returns to where the tab was, Forward undoes it', () => {
      const store = createLayoutStore();
      store.getState().openTarget(obj('a'));
      store.getState().openTarget(obj('b'));
      store.getState().goBack();
      expect(activeTarget(store.getState())).toEqual(obj('a'));
      store.getState().goBack();
      expect(activeTarget(store.getState())).toEqual({ kind: 'home' });
      store.getState().goBack(); // nothing before Home: stays
      expect(activeTarget(store.getState())).toEqual({ kind: 'home' });
      store.getState().goForward();
      store.getState().goForward();
      expect(activeTarget(store.getState())).toEqual(obj('b'));
      store.getState().goForward(); // nothing ahead: stays
      expect(activeTarget(store.getState())).toEqual(obj('b'));
    });

    it('going somewhere new after Back drops what was ahead', () => {
      const store = createLayoutStore();
      store.getState().openTarget(obj('a'));
      store.getState().goBack();
      store.getState().openTarget(obj('c'));
      expect(activeTab(store.getState())?.forward).toEqual([]);
      store.getState().goBack();
      expect(activeTarget(store.getState())).toEqual({ kind: 'home' });
    });

    it('each tab keeps its own history; a new tab starts with none', () => {
      const store = createLayoutStore();
      store.getState().openTarget(obj('a'));
      store.getState().openInNewTab(obj('b'));
      expect(activeTab(store.getState())?.back).toEqual([]);
      store.getState().goBack();
      expect(activeTarget(store.getState())).toEqual(obj('b'));
      store.getState().selectIndex(0);
      store.getState().goBack();
      expect(activeTarget(store.getState())).toEqual({ kind: 'home' });
    });

    it('selecting a place open in another tab, or moving within one, adds no step', () => {
      const store = createLayoutStore({ kind: 'settings', section: 'general' });
      store.getState().openTarget({ kind: 'settings', section: 'ai' });
      expect(activeTab(store.getState())?.back).toEqual([]);
      store.getState().openInNewTab(obj('a'));
      store.getState().openTarget({ kind: 'settings', section: 'sync' });
      expect(store.getState().tabs.every((t) => t.back.length === 0)).toBe(true);
    });

    it(`remembers the last ${HISTORY_LIMIT} places`, () => {
      const store = createLayoutStore();
      for (let i = 0; i < HISTORY_LIMIT + 10; i++) store.getState().openTarget(obj(`o${i}`));
      const back = activeTab(store.getState())!.back;
      expect(back).toHaveLength(HISTORY_LIMIT);
      expect(back[back.length - 1]).toEqual(obj(`o${HISTORY_LIMIT + 8}`));
    });
  });
});
