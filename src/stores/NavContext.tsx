import { createContext, useContext, useRef, useState, useEffect, useCallback, type ReactNode } from 'react';
import { useStore } from 'zustand';
import type { ViewTarget } from '../lib/nav/target';
import { targetKey } from '../lib/nav/target';
import { createLayoutStore, activeTarget, activeTab, type LayoutStore, type Tab } from './useLayoutStore';

interface NavContextValue {
  store: LayoutStore;
}

const NavCtx = createContext<NavContextValue | null>(null);

export function NavProvider({
  children,
  initial = { kind: 'home' } as ViewTarget,
  onNavigate,
}: {
  children: ReactNode;
  initial?: ViewTarget;
  onNavigate?: (t: ViewTarget) => void;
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

export function useLayout(): {
  tabs: Tab[];
  activeTabId: string;
  openInNewTab: (t: ViewTarget) => void;
  closeTab: (id: string) => void;
  selectTab: (id: string) => void;
  selectIndex: (n: number) => void;
} {
  const store = useNavStore();
  const tabs = useStore(store, (s) => s.tabs);
  const activeTabId = useStore(store, (s) => s.activeTabId);
  const { openInNewTab, closeTab, selectTab, selectIndex } = store.getState();
  return { tabs, activeTabId, openInNewTab, closeTab, selectTab, selectIndex };
}

/** Back and forward in the active tab, and whether each has somewhere to go. */
export function useHistoryNav(): { canGoBack: boolean; canGoForward: boolean; goBack: () => void; goForward: () => void } {
  const store = useNavStore();
  const canGoBack = useStore(store, (s) => (activeTab(s)?.back.length ?? 0) > 0);
  const canGoForward = useStore(store, (s) => (activeTab(s)?.forward.length ?? 0) > 0);
  const { goBack, goForward } = store.getState();
  return { canGoBack, canGoForward, goBack, goForward };
}
