import { createContext, useContext, useRef, useState, useEffect, useCallback, type ReactNode } from 'react';
import { useStore } from 'zustand';
import type { ViewTarget } from '../lib/nav/target';
import { targetKey } from '../lib/nav/target';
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

export function useNav(): { currentTarget: ViewTarget; openTarget: (t: ViewTarget) => void } {
  const store = useNavStore();
  const currentTarget = useStore(store, activeTarget);
  const openTarget = useCallback((t: ViewTarget) => store.getState().openTarget(t), [store]);
  return { currentTarget, openTarget };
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
  const { openInNewTab, closeTab, selectTab, selectIndex, closeTabs, moveTab, reopenTab } = store.getState();
  return { tabs, activeTabId, openInNewTab, closeTab, selectTab, selectIndex, closeTabs, moveTab, reopenTab, canReopen };
}

/** Back and forward in the active tab, and whether each has somewhere to go. */
export function useHistoryNav(): { canGoBack: boolean; canGoForward: boolean; goBack: () => void; goForward: () => void } {
  const store = useNavStore();
  const canGoBack = useStore(store, (s) => (activeTab(s)?.back.length ?? 0) > 0);
  const canGoForward = useStore(store, (s) => (activeTab(s)?.forward.length ?? 0) > 0);
  const { goBack, goForward } = store.getState();
  return { canGoBack, canGoForward, goBack, goForward };
}
