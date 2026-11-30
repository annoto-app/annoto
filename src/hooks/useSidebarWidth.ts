import { useCallback, useEffect, useState } from 'react';

// The sidebar's width, dragged from its edge and kept across reloads (localStorage, like
// useCollapsedTypes). The default matches --sidebar-width in tokens/spacing.css.
const WIDTH_KEY = 'annoto-sidebar-width';
export const SIDEBAR_DEFAULT = 264;
export const SIDEBAR_MIN = 200;
export const SIDEBAR_MAX = 420;

const clamp = (w: number): number => Math.round(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, w)));

function readWidth(): number {
  try {
    const saved = Number(localStorage.getItem(WIDTH_KEY));
    return saved ? clamp(saved) : SIDEBAR_DEFAULT;
  } catch {
    return SIDEBAR_DEFAULT; // storage blocked: the default width still works
  }
}

export function useSidebarWidth(): { width: number; setWidth: (w: number) => void } {
  const [width, set] = useState(readWidth);
  useEffect(() => {
    try {
      localStorage.setItem(WIDTH_KEY, String(width));
    } catch {
      /* storage blocked: the width lasts until reload */
    }
  }, [width]);
  const setWidth = useCallback((w: number) => set(clamp(w)), []);
  return { width, setWidth };
}
