import { ACTIONS, comboParts, formatCombo, keysFor, type ActionId, type Scope } from '../../lib/keymap/keymap';

export const isMac = (userAgent: string = navigator.userAgent): boolean => /Mac/.test(userAgent);
export const isWindows = (userAgent: string = navigator.userAgent): boolean => /Windows/.test(userAgent);

/** ⌘K on a Mac, Ctrl+K elsewhere: the app takes either modifier (App.tsx). For the fixed ones. */
export function modKey(key: string, userAgent?: string): string {
  return isMac(userAgent) ? `⌘${key}` : `Ctrl+${key}`;
}

/** An action's shortcut as this platform writes it (⌘⌥A, Win+Alt+A…). */
export function shortcutLabel(id: ActionId, combo: string = keysFor(id)): string {
  return formatCombo(combo, scopeOf(id), isMac());
}

/** The same, as keycaps. */
export function shortcutParts(id: ActionId, combo: string = keysFor(id)): string[] {
  return comboParts(combo, scopeOf(id), isMac());
}

export function scopeOf(id: ActionId): Scope {
  return ACTIONS.find((a) => a.id === id)?.scope ?? 'app';
}
