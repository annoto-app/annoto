import { useEffect, useRef, type ReactElement } from 'react';
import { closeDrawer } from '../../hooks/useSidebarHidden';

/**
 * The page beside the open drawer, dimmed (styles/phone.css; a wide window never shows it). A tap on it shuts the
 * drawer, and so do Escape and opening a page, the one already open included.
 */
export function DrawerScrim({ page }: { page: unknown }): ReactElement {
  const shown = useRef(page);
  useEffect(() => {
    if (shown.current === page) return;
    shown.current = page;
    closeDrawer();
  }, [page]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) closeDrawer(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  return <div className="app-drawer-scrim" aria-hidden="true" onClick={closeDrawer} />;
}
