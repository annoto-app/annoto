import { targetKey, type ViewTarget } from '../lib/nav/target';
import type { Tab } from './useLayoutStore';

/**
 * Navigation on a phone, on the same tabs as the desktop's: each place at the bottom of the screen is a tab with a
 * pile of pages of its own. A page opens on top of the pile it is opened from, and Back takes it off. Pure.
 */
export const PLACES = ['home', 'today', 'tasks', 'browse'] as const;
export type Place = (typeof PLACES)[number];

/** Which way the page turns: a new one over the old, or back to the one under it. Null: no page turns. */
export type Way = 'push' | 'pop' | null;

export interface Tabs { tabs: Tab[]; activeTabId: string }
export interface Step extends Tabs { way: Way }

/** The page at the bottom of a place's pile. */
export const rootOf = (place: Place, today: string): ViewTarget => (place === 'today' ? { kind: 'day', date: today } : { kind: place });

/** The place a page belongs to, when nothing says where it was opened from. */
function placeOf({ kind }: ViewTarget): Place {
  if (kind === 'home' || kind === 'tasks') return kind;
  return kind === 'day' || kind === 'week' ? 'today' : 'browse';
}

export const tabPlace = (tab: Tab): Place => tab.place ?? placeOf(tab.target);

/** The page is the first of its place: there is nothing to go back to. */
export const isRoot = (tab: Tab): boolean => tab.back.length === 0 && tab.target.kind === rootOf(tabPlace(tab), '').kind;

const same = (a: ViewTarget, b: ViewTarget): boolean => targetKey(a) === targetKey(b)
  && (a.kind !== 'settings' || b.kind !== 'settings' || (a.section === b.section && a.typeId === b.typeId && a.templateId === b.templateId));

const put = ({ tabs }: Tabs, tab: Tab): Tab[] => (tabs.some((t) => t.id === tab.id) ? tabs.map((t) => (t.id === tab.id ? tab : t)) : [...tabs, tab]);

/** The page under this one; for one with nothing under it (a restored page), the first of its place. */
export function under(tab: Tab, today: string): Tab {
  if (tab.back.length > 0) return { ...tab, target: tab.back[tab.back.length - 1], back: tab.back.slice(0, -1), forward: [] };
  return isRoot(tab) ? tab : { ...tab, target: rootOf(tabPlace(tab), today), forward: [] };
}

/** A place, as it was left; the one in front goes back to its first page. `isThere` skips pages whose object is gone. */
export function toPlace(from: Tabs, place: Place, today: string, id: string, isThere: (t: ViewTarget) => boolean = () => true): Step {
  const root = rootOf(place, today);
  const tab = from.tabs.find((t) => tabPlace(t) === place);
  if (!tab || tab.id === from.activeTabId) {
    const way = tab && !isRoot(tab) ? 'pop' : null;
    const first: Tab = { id: tab?.id ?? id, place, target: root, back: [], forward: [] };
    return { tabs: put(from, first), activeTabId: first.id, way };
  }
  const pile = [...tab.back, tab.target].filter(isThere);
  // Today is today's: a day left there yesterday is not.
  const target = pile.length === 0 || (pile.length === 1 && pile[0].kind === 'day') ? root : pile[pile.length - 1];
  return { tabs: put(from, { ...tab, place, target, back: pile.slice(0, -1) }), activeTabId: tab.id, way: null };
}

/** A page opened from the one in front. */
export function toPage(from: Tabs, target: ViewTarget, today: string, id: string): Step {
  if (target.kind === 'home' || target.kind === 'tasks' || target.kind === 'browse') {
    const step = toPlace(from, target.kind, today, id);
    // Called by its name it opens on its first page, wherever it was left.
    const tab = step.tabs.find((t) => t.id === step.activeTabId)!;
    return { ...step, tabs: put(step, { ...tab, target, back: [] }) };
  }
  const tab = from.tabs.find((t) => t.id === from.activeTabId) ?? from.tabs[0];
  const stay = { tabs: from.tabs, activeTabId: tab.id, way: null };
  if (same(tab.target, target)) return stay;
  const step = (next: Partial<Tab>, way: Way): Step => ({ tabs: put(from, { ...tab, place: tabPlace(tab), forward: [], ...next }), activeTabId: tab.id, way });
  // Another day, another week: the same page, turned to it.
  if (target.kind === tab.target.kind && (target.kind === 'day' || target.kind === 'week')) return step({ target }, null);
  // Settings leads back up by name ("Types" over a type).
  const last = tab.back[tab.back.length - 1];
  if (target.kind === 'settings' && last && same(last, target)) return step({ target, back: tab.back.slice(0, -1) }, 'pop');
  return step({ target, back: [...tab.back, tab.target] }, 'push');
}

/** The one tab a phone starts with: the page it was left on, over the first of its place. */
export function startOn(target: ViewTarget, today: string, id: string): Tab {
  const place = placeOf(target);
  const alone: Tab = { id, place, target, back: [], forward: [] };
  if (isRoot(alone)) return alone;
  const inSettings = target.kind === 'settings' && target.section !== undefined;
  return { ...alone, back: [rootOf(place, today), ...(inSettings ? [{ kind: 'settings' } as const] : [])] };
}
