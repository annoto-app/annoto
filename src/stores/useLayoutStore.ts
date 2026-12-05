import { createStore } from 'zustand/vanilla';
import type { ViewTarget } from '../lib/nav/target';
import { targetKey } from '../lib/nav/target';

export interface Tab {
  id: string;
  target: ViewTarget;
  /** Where the tab was before, oldest first: Back pops the last. */
  back: ViewTarget[];
  /** Where Back came from, nearest last: Forward pops the last. Cleared by going somewhere new. */
  forward: ViewTarget[];
}

/** Places a tab remembers each way. ponytail: a cap, not a policy; raise it if people ask for more. */
export const HISTORY_LIMIT = 50;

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
  /** The active tab goes back to where it was before; no-op at its first place. */
  goBack(): void;
  /** Undoes a goBack; no-op when there is nothing to go forward to. */
  goForward(): void;
}

export type LayoutStore = ReturnType<typeof createLayoutStore>;

const tabAt = (id: string, target: ViewTarget): Tab => ({ id, target, back: [], forward: [] });
const capped = (list: ViewTarget[]) => list.slice(-HISTORY_LIMIT);

/** The active tab, if any. */
export function activeTab(s: Pick<LayoutState, 'tabs' | 'activeTabId'>): Tab | undefined {
  return s.tabs.find((t) => t.id === s.activeTabId);
}

/** The active tab's target (Home fallback if somehow unset). */
export function activeTarget(s: LayoutState): ViewTarget {
  return s.tabs.find((t) => t.id === s.activeTabId)?.target ?? { kind: 'home' };
}

export function createLayoutStore(initial: ViewTarget = { kind: 'home' }) {
  let seq = 0;
  const nextId = () => `t${++seq}`; // per-store monotonic counter (deterministic, no Date.now/random)
  const firstId = nextId();

  return createStore<LayoutState>((set, get) => ({
    tabs: [tabAt(firstId, initial)],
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
      set({
        tabs: tabs.map((t) => (t.id === activeTabId ? { ...t, target, back: capped([...t.back, t.target]), forward: [] } : t)),
      });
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
      set({ tabs: [...tabs, tabAt(id, target)], activeTabId: id });
    },

    closeTab: (id) => {
      const { tabs, activeTabId } = get();
      const idx = tabs.findIndex((t) => t.id === id);
      if (idx === -1) return;
      const remaining = tabs.filter((t) => t.id !== id);
      if (remaining.length === 0) {
        const nid = nextId();
        set({ tabs: [tabAt(nid, { kind: 'home' })], activeTabId: nid });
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

    // ponytail: a place open in another tab may come back here too, as in a browser; openTarget still dedupes.
    goBack: () => {
      const { tabs, activeTabId } = get();
      set({
        tabs: tabs.map((t) => {
          if (t.id !== activeTabId || t.back.length === 0) return t;
          return { ...t, target: t.back[t.back.length - 1], back: t.back.slice(0, -1), forward: capped([...t.forward, t.target]) };
        }),
      });
    },

    goForward: () => {
      const { tabs, activeTabId } = get();
      set({
        tabs: tabs.map((t) => {
          if (t.id !== activeTabId || t.forward.length === 0) return t;
          return { ...t, target: t.forward[t.forward.length - 1], forward: t.forward.slice(0, -1), back: capped([...t.back, t.target]) };
        }),
      });
    },
  }));
}
