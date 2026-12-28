import { createContext, useContext, useRef, useState, useEffect, useCallback, type ReactNode } from 'react';
import { useStore } from 'zustand';
import type { ViewTarget } from '../lib/nav/target';
import { targetKey } from '../lib/nav/target';
import { isPhone, useIsPhone } from '../hooks/usePhone';
import { todayIso } from '../lib/date/day';
import { turnPage } from '../lib/motion/pages';
import { isRoot, tabPlace, toPage, toPlace, type Place } from './phoneNav';
import { keepHistory, pageBack } from './phoneHistory';
import { createLayoutStore, activeTarget, activeTab, type LayoutState, type LayoutStore, type OpenTabs, type Tab } from './useLayoutStore';

interface NavContextValue {
  store: LayoutStore;
}

const NavCtx = createContext<NavContextValue | null>(null);

export function NavProvider({
  children,
  initial = { kind: 'home' } as ViewTarget,
  onNavigate,
  onTabs,
}: {
  children: ReactNode;
  /** One place, or the tabs to open with (lib/nav/savedTabs). */
  initial?: ViewTarget | OpenTabs;
  onNavigate?: (t: ViewTarget) => void;
  /** Told of the open tabs after each change. */
  onTabs?: (tabs: OpenTabs) => void;
}) {
  // One layout store per provider instance (test isolation; mirrors createWorkspaceStore).
  // useState's lazy initializer creates it exactly once, without a ref read in render.
  const [store] = useState(() => createLayoutStore(initial));

  // Escape hatch: fire onNavigate when the active target changes. Keep the latest
  // callback in a ref (updated in an effect, not during render).
  const navRef = useRef(onNavigate);
  useEffect(() => {
    navRef.current = onNavigate;
  }, [onNavigate]);
  useEffect(() => {
    let prevKey = targetKey(activeTarget(store.getState()));
    return store.subscribe((state) => {
      const t = activeTarget(state);
      const k = targetKey(t);
      if (k !== prevKey) {
        prevKey = k;
        navRef.current?.(t);
      }
    });
  }, [store]);

  const tabsRef = useRef(onTabs);
  useEffect(() => { tabsRef.current = onTabs; }, [onTabs]);
  useEffect(() => store.subscribe(({ tabs, activeTabId }, prev) => {
    if (tabs === prev.tabs && activeTabId === prev.activeTabId) return;
    tabsRef.current?.({ targets: tabs.map((t) => t.target), active: tabs.findIndex((t) => t.id === activeTabId) });
  }), [store]);

  return <NavCtx.Provider value={{ store }}>{children}</NavCtx.Provider>;
}

function useNavStore(): LayoutStore {
  const ctx = useContext(NavCtx);
  if (!ctx) throw new Error('useNav must be used within NavProvider');
  return ctx.store;
}

/** Opens a page; on a phone it turns, over the one it is opened from. */
function open(store: LayoutStore, target: ViewTarget): void {
  const change = () => store.getState().openTarget(target);
  const way = isPhone() ? toPage(store.getState(), target, todayIso(), '').way : null;
  if (way) turnPage(way, change); else change();
}

export function useNav(): { currentTarget: ViewTarget; openTarget: (t: ViewTarget) => void; leave: () => void } {
  const store = useNavStore();
  const currentTarget = useStore(store, activeTarget);
  const openTarget = useCallback((t: ViewTarget) => open(store, t), [store]);
  /** Off a page that is no more: to the Home, or on a phone to the page under it. */
  const leave = useCallback(() => (isPhone() ? pageBack(store) : store.getState().openTarget({ kind: 'home' })), [store]);
  return { currentTarget, openTarget, leave };
}

/** The layout store itself, for what must not re-render; null outside a NavProvider. */
export function useOptionalLayoutStore(): LayoutStore | null {
  return useContext(NavCtx)?.store ?? null;
}

export function useLayout(): {
  tabs: Tab[];
  activeTabId: string;
  openInNewTab: (t: ViewTarget) => void;
  closeTab: (id: string) => void;
  selectTab: (id: string) => void;
  selectIndex: (n: number) => void;
  closeTabs: LayoutState['closeTabs'];
  moveTab: LayoutState['moveTab'];
  reopenTab: LayoutState['reopenTab'];
  /** Whether ⌘⇧T has a tab to bring back. */
  canReopen: boolean;
} {
  const store = useNavStore();
  const tabs = useStore(store, (s) => s.tabs);
  const activeTabId = useStore(store, (s) => s.activeTabId);
  const canReopen = useStore(store, (s) => s.closed.length > 0);
  const { closeTab, selectTab, selectIndex, closeTabs, moveTab, reopenTab } = store.getState();
  // A phone has no tabs: there it opens as any page does.
  const openInNewTab = useCallback((t: ViewTarget) => (isPhone() ? open(store, t) : store.getState().openInNewTab(t)), [store]);
  return { tabs, activeTabId, openInNewTab, closeTab, selectTab, selectIndex, closeTabs, moveTab, reopenTab, canReopen };
}

/** Back and forward in the active tab, and whether each has somewhere to go. */
export function useHistoryNav(): { canGoBack: boolean; canGoForward: boolean; goBack: () => void; goForward: () => void } {
  const store = useNavStore();
  const phone = useIsPhone();
  const canGoBack = useStore(store, (s) => { const tab = activeTab(s); return !!tab && (phone ? !isRoot(tab) : tab.back.length > 0); });
  const canGoForward = useStore(store, (s) => (activeTab(s)?.forward.length ?? 0) > 0);
  const goBack = useCallback(() => (isPhone() ? pageBack(store) : store.getState().goBack()), [store]);
  return { canGoBack, canGoForward, goBack, goForward: store.getState().goForward };
}

/** The places at the bottom of a phone's screen (components/phone/PhoneBar), and the page in front. */
export function usePlaces(): {
  place: Place;
  /** The page in front is the first of its place. */
  root: boolean;
  /** Changes with the page in front. */
  page: string;
  openPlace: (place: Place, isThere: (t: ViewTarget) => boolean) => void;
  keepHistory: (onBack: () => void) => () => void;
} {
  const store = useNavStore();
  const tab = useStore(store, (s) => activeTab(s)!);
  const openPlace = useCallback((place: Place, isThere: (t: ViewTarget) => boolean) => {
    const change = () => store.getState().openPlace(place, isThere);
    // Another place is simply there; the one in front turns back to its first page.
    if (toPlace(store.getState(), place, todayIso(), '', isThere).way) turnPage('pop', change); else change();
  }, [store]);
  const keep = useCallback((onBack: () => void) => keepHistory(store, onBack), [store]);
  return { place: tabPlace(tab), root: isRoot(tab), page: `${tab.id}|${tab.back.length}|${targetKey(tab.target)}`, openPlace, keepHistory: keep };
}
