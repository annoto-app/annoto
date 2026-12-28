import type { MouseEvent } from 'react';
import type { ViewTarget } from '../../lib/nav/target';
import { useLayout, useNav } from '../../stores/NavContext';

export interface RowNav { onClick: (e: MouseEvent) => void; onAuxClick: (e: MouseEvent) => void }

/** A row's clicks: a plain one opens in the active tab, one with ⌘/Ctrl or the middle button in a new tab. */
export function useRowNav(): (target: ViewTarget) => RowNav {
  const { openTarget } = useNav();
  const { openInNewTab } = useLayout();
  return (target) => ({
    onClick: (e) => {
      if (e.metaKey || e.ctrlKey) openInNewTab(target);
      else openTarget(target);
    },
    onAuxClick: (e) => {
      if (e.button === 1) { e.preventDefault(); openInNewTab(target); }
    },
  });
}
