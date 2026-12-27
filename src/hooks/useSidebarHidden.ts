import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';

// Whether the sidebar is put away, per device like its width. A store of its own: the sidebar, the tab strip's
// button, the shortcut and the palette all read or change it.
const KEY = 'annoto-sidebar-hidden';
const listeners = new Set<() => void>();
let unsaved = false; // what is in force when storage is blocked

// A window as narrow as a phone has no room beside the page. There the sidebar is a drawer over it (styles/phone.css):
// shut at first, open for a moment, and never saved, so what a wide window remembers stays.
const NARROW = '(max-width: 640px)';
const isNarrow = (): boolean => window.matchMedia?.(NARROW).matches ?? false;
let drawerOpen = false;

function read(): boolean {
  if (isNarrow()) return !drawerOpen;
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return unsaved;
  }
}

function save(hidden: boolean): void {
  unsaved = hidden;
  try {
    localStorage.setItem(KEY, hidden ? '1' : '0');
  } catch {
    /* storage blocked: lasts until reload */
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
  if (isNarrow()) drawerOpen = !hidden;
  else save(hidden);
  // Drawn first, so the button that takes the focus already says "Show sidebar" in its tooltip.
  flushSync(() => listeners.forEach((notify) => notify()));
  if (strands) focusToggle();
}

export const toggleSidebar = (): void => setSidebarHidden(!read());

/** Shuts the drawer of a narrow window. Beside the page the sidebar stays. */
export function closeDrawer(): void {
  if (!drawerOpen || !isNarrow()) return;
  rescueSidebarFocus();
  drawerOpen = false;
  listeners.forEach((notify) => notify());
}

function subscribe(notify: () => void): () => void {
  const narrow = window.matchMedia?.(NARROW);
  const resized = () => {
    drawerOpen = false; // a phone turned on its side and back: the drawer does not come back over the page
    notify();
  };
  narrow?.addEventListener('change', resized);
  listeners.add(notify);
  return () => {
    narrow?.removeEventListener('change', resized);
    listeners.delete(notify);
  };
}

export const useSidebarHidden = (): boolean => useSyncExternalStore(subscribe, read);
