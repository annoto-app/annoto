import { createStore } from 'zustand/vanilla';
import type { ViewTarget } from '../lib/nav/target';
import { targetKey } from '../lib/nav/target';
import { isPhone } from '../hooks/usePhone';
import { todayIso } from '../lib/date/day';
import { startOn, toPage, toPlace, under, type Place } from './phoneNav';

export interface Tab {
  id: string;
  target: ViewTarget;
  /** Where the tab was before, oldest first: Back pops the last. */
  back: ViewTarget[];
  /** Where Back came from, nearest last: Forward pops the last. Cleared by going somewhere new. */
  forward: ViewTarget[];
  /** On a phone, the place at the bottom of the screen whose pages these are (stores/phoneNav). */
  place?: Place;
}

/** The tabs a layout opens with, and which one is in front. */
export interface OpenTabs { targets: ViewTarget[]; active: number }

/** Closed tabs ⌘⇧T can bring back. */
const CLOSED_LIMIT = 20;
interface ClosedTab { tab: Tab; index: number }

/** Places a tab remembers each way. ponytail: a cap, not a policy; raise it if people ask for more. */
export const HISTORY_LIMIT = 50;

export interface LayoutState {
  tabs: Tab[];
  activeTabId: string;
  /** The tabs closed since the start, the last one last. */
  closed: ClosedTab[];
  /** Browser "navigate here": dedupe by targetKey → select; else replace the active tab's target. */
  openTarget(target: ViewTarget): void;
  /** Dedupe by targetKey → select; else push a new tab and activate it. */
  openInNewTab(target: ViewTarget): void;
  /** On a phone: a place of the bottom bar, as it was left; the one in front goes back to its first page. */
  openPlace(place: Place, isThere?: (target: ViewTarget) => boolean): void;
  /** Remove a tab; closing the active one focuses the right neighbor (else left); closing the last → one fresh Home tab. */
  closeTab(id: string): void;
  /** Closes every tab but this one, or the ones after it. */
  closeTabs(id: string, which: 'others' | 'after'): void;
  /** The last closed tab, back where it was with its history. `isThere` skips the ones whose object is gone. */
  reopenTab(isThere?: (target: ViewTarget) => boolean): void;
  /** Puts a tab at `index`, the others closing up around it. */
  moveTab(id: string, index: number): void;
  selectTab(id: string): void;
  /** ⌘1..9 → tabs[n]; out-of-range is a no-op. */
  selectIndex(n: number): void;
  /** The active tab goes back to where it was before; no-op at its first place. */
  goBack(): void;
  /** Undoes a goBack; no-op when there is nothing to go forward to. */
  goForward(): void;
  /** How far down the active tab's place was scrolled when it was last on screen; 0 for one just opened. */
  scrollTop(): number;
  rememberScroll(top: number): void;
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

export function createLayoutStore(initial: ViewTarget | OpenTabs = { kind: 'home' }) {
  let seq = 0;
  const nextId = () => `t${++seq}`; // per-store monotonic counter (deterministic, no Date.now/random)
  const { targets, active } = 'targets' in initial ? initial : { targets: [initial], active: 0 };
  const opening = isPhone()
    ? [startOn(targets[active] ?? { kind: 'home' }, todayIso(), nextId())]
    : (targets.length ? targets : [{ kind: 'home' } as const]).map((t) => tabAt(nextId(), t));

  // Not state: nothing on screen is drawn from it, and it changes with every scroll.
  const scrolled = new Map<string, number>();
  const placeOf = (tab: Tab | undefined) => (tab ? `${tab.id}|${targetKey(tab.target)}` : '');

  return createStore<LayoutState>((set, get) => {
    /** A phone has no tabs to look for the page in: it opens over the one in front. */
    const openOver = (target: ViewTarget) => {
      const { tabs, activeTabId, way } = toPage(get(), target, todayIso(), nextId());
      if (way === 'push') scrolled.delete(`${activeTabId}|${targetKey(target)}`);
      set({ tabs, activeTabId });
    };
    return ({
    tabs: opening,
    activeTabId: (opening[active] ?? opening[0]).id,
    closed: [],

    openTarget: (target) => {
      if (isPhone()) { openOver(target); return; }
      const { tabs, activeTabId } = get();
      const key = targetKey(target);
      const existing = tabs.find((t) => targetKey(t.target) === key);
      if (existing) {
        // Same tab, maybe another place in it (Settings at another section).
        set({ activeTabId: existing.id, tabs: tabs.map((t) => (t.id === existing.id ? { ...t, target } : t)) });
        return;
      }
      scrolled.delete(`${activeTabId}|${key}`); // a new visit starts at the top; Back returns to the old one
      set({
        tabs: tabs.map((t) => (t.id === activeTabId ? { ...t, target, back: capped([...t.back, t.target]), forward: [] } : t)),
      });
    },

    openInNewTab: (target) => {
      if (isPhone()) { openOver(target); return; }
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

    openPlace: (place, isThere) => {
      const { tabs, activeTabId } = toPlace(get(), place, todayIso(), nextId(), isThere);
      set({ tabs, activeTabId });
    },

    closeTab: (id) => {
      const { tabs, activeTabId } = get();
      const idx = tabs.findIndex((t) => t.id === id);
      if (idx === -1) return;
      const remaining = tabs.filter((t) => t.id !== id);
      const closed = [...get().closed, { tab: tabs[idx], index: idx }].slice(-CLOSED_LIMIT);
      if (remaining.length === 0) {
        // The last tab turns into a Home: closing that one again is nothing to bring back.
        const wasHome = tabs[idx].target.kind === 'home' && tabs[idx].back.length === 0;
        const nid = nextId();
        set({ tabs: [tabAt(nid, { kind: 'home' })], activeTabId: nid, closed: wasHome ? get().closed : closed });
        return;
      }
      let nextActive = activeTabId;
      if (id === activeTabId) {
        // remaining[idx] is the element that was to the right; fall back to the left.
        nextActive = (remaining[idx] ?? remaining[idx - 1]).id;
      }
      set({ tabs: remaining, activeTabId: nextActive, closed });
    },

    closeTabs: (id, which) => {
      const { tabs, activeTabId, closed } = get();
      const at = tabs.findIndex((t) => t.id === id);
      if (at === -1) return;
      const goes = (i: number) => (which === 'others' ? i !== at : i > at);
      const left = tabs.filter((_, i) => !goes(i));
      set({
        tabs: left,
        activeTabId: left.some((t) => t.id === activeTabId) ? activeTabId : id,
        // Last first, so ⌘⇧T brings them back from the left.
        closed: [...closed, ...tabs.map((tab, index) => ({ tab, index })).filter((_, i) => goes(i)).reverse()].slice(-CLOSED_LIMIT),
      });
    },

    reopenTab: (isThere = () => true) => {
      const { tabs, closed } = get();
      let last = closed.length - 1;
      while (last >= 0 && !isThere(closed[last].tab.target)) last -= 1;
      if (last < 0) { set({ closed: [] }); return; }
      const { tab, index } = closed[last];
      const rest = closed.slice(0, last);
      const open = tabs.find((t) => targetKey(t.target) === targetKey(tab.target));
      if (open) { set({ activeTabId: open.id, closed: rest }); return; }
      set({ tabs: [...tabs.slice(0, index), tab, ...tabs.slice(index)], activeTabId: tab.id, closed: rest });
    },

    moveTab: (id, index) => {
      const { tabs } = get();
      const tab = tabs.find((t) => t.id === id);
      if (!tab) return;
      const others = tabs.filter((t) => t.id !== id);
      const at = Math.max(0, Math.min(index, others.length));
      set({ tabs: [...others.slice(0, at), tab, ...others.slice(at)] });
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
      if (isPhone()) { set({ tabs: tabs.map((t) => (t.id === activeTabId ? under(t, todayIso()) : t)) }); return; }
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

    scrollTop: () => scrolled.get(placeOf(activeTab(get()))) ?? 0,
    rememberScroll: (top) => void scrolled.set(placeOf(activeTab(get())), top),
    });
  });
}
