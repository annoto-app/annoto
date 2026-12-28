import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';

// Whether the sidebar is put away, per device like its width. A store of its own: the sidebar, the tab strip's
// button, the shortcut and the palette all read or change it.
const KEY = 'annoto-sidebar-hidden';
const listeners = new Set<() => void>();
let unsaved = false; // what is in force when storage is blocked

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return unsaved;
  }
}

const focusInSidebar = (): boolean => !!document.activeElement?.closest('.app-sidebar, .app-resizer');
const focusToggle = (): void => document.querySelector<HTMLElement>('[data-sidebar-toggle]')?.focus({ preventScroll: true });

/** If focus is in the sidebar, moves it to the button that brings the sidebar back: hidden, it would be lost. */
export function rescueSidebarFocus(): void {
  if (focusInSidebar()) focusToggle();
}

export function setSidebarHidden(hidden: boolean): void {
  const strands = hidden && focusInSidebar();
  unsaved = hidden;
  try {
    localStorage.setItem(KEY, hidden ? '1' : '0');
  } catch {
    /* storage blocked: lasts until reload */
  }
  // Drawn first, so the button that takes the focus already says "Show sidebar" in its tooltip.
  flushSync(() => listeners.forEach((notify) => notify()));
  if (strands) focusToggle();
}

export const toggleSidebar = (): void => setSidebarHidden(!read());

function subscribe(notify: () => void): () => void {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
}

export const useSidebarHidden = (): boolean => useSyncExternalStore(subscribe, read);
