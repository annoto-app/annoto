import { createStore } from 'zustand/vanilla';
import type { ViewTarget } from '../lib/nav/target';
import { targetKey } from '../lib/nav/target';

export interface Tab {
  id: string;
  target: ViewTarget;
}

export interface LayoutState {
  tabs: Tab[];
  activeTabId: string;
  /** Browser "navigate here": dedupe by targetKey → select; else replace the active tab's target. */
  openTarget(target: ViewTarget): void;
  /** Dedupe by targetKey → select; else push a new tab and activate it. */
  openInNewTab(target: ViewTarget): void;
  /** Remove a tab; closing the active one focuses the right neighbor (else left); closing the last → one fresh Home tab. */
  closeTab(id: string): void;
  selectTab(id: string): void;
  /** ⌘1..9 → tabs[n]; out-of-range is a no-op. */
  selectIndex(n: number): void;
}

export type LayoutStore = ReturnType<typeof createLayoutStore>;

/** The active tab's target (Home fallback if somehow unset). */
export function activeTarget(s: LayoutState): ViewTarget {
  return s.tabs.find((t) => t.id === s.activeTabId)?.target ?? { kind: 'home' };
}

export function createLayoutStore(initial: ViewTarget = { kind: 'home' }) {
  let seq = 0;
  const nextId = () => `t${++seq}`; // per-store monotonic counter (deterministic, no Date.now/random)
  const firstId = nextId();

  return createStore<LayoutState>((set, get) => ({
    tabs: [{ id: firstId, target: initial }],
    activeTabId: firstId,

    openTarget: (target) => {
      const { tabs, activeTabId } = get();
      const key = targetKey(target);
      const existing = tabs.find((t) => targetKey(t.target) === key);
      if (existing) {
        // Same tab, maybe another place in it (Settings at another section).
        set({ activeTabId: existing.id, tabs: tabs.map((t) => (t.id === existing.id ? { ...t, target } : t)) });
        return;
      }
      set({ tabs: tabs.map((t) => (t.id === activeTabId ? { ...t, target } : t)) });
    },

    openInNewTab: (target) => {
      const { tabs } = get();
      const key = targetKey(target);
      const existing = tabs.find((t) => targetKey(t.target) === key);
      if (existing) {
        // Same tab, maybe another place in it (Settings at another section) — as openTarget.
        set({ activeTabId: existing.id, tabs: tabs.map((t) => (t.id === existing.id ? { ...t, target } : t)) });
        return;
      }
      const id = nextId();
      set({ tabs: [...tabs, { id, target }], activeTabId: id });
    },

    closeTab: (id) => {
      const { tabs, activeTabId } = get();
      const idx = tabs.findIndex((t) => t.id === id);
      if (idx === -1) return;
      const remaining = tabs.filter((t) => t.id !== id);
      if (remaining.length === 0) {
        const nid = nextId();
        set({ tabs: [{ id: nid, target: { kind: 'home' } }], activeTabId: nid });
        return;
      }
      let nextActive = activeTabId;
      if (id === activeTabId) {
        // remaining[idx] is the element that was to the right; fall back to the left.
        nextActive = (remaining[idx] ?? remaining[idx - 1]).id;
      }
      set({ tabs: remaining, activeTabId: nextActive });
    },

    selectTab: (id) => {
      if (get().tabs.some((t) => t.id === id)) set({ activeTabId: id });
    },

    selectIndex: (n) => {
      const t = get().tabs[n];
      if (t) set({ activeTabId: t.id });
    },
  }));
}
