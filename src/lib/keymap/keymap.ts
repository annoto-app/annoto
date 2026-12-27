import { useSyncExternalStore } from 'react';

/*
 * The shortcuts a person can change (Settings › Keyboard). A combo is "Mod+Super+Alt+Shift+<code>":
 * Mod is ⌘ on a Mac (Ctrl there counts too) and Ctrl elsewhere, Super is the Windows key (never on
 * a Mac), the key is KeyboardEvent.code, so ⌥ and keyboard layouts do not change what a key press
 * reads as. Only what differs from the defaults is kept (localStorage), so a later default change
 * reaches everyone else.
 * On a Mac the launcher and dictation also take fn on its own (FN): no system shortcut can carry
 * it, so AppKit watches it (src-tauri/src/fn_key.rs, src/lib/keymap/fnKey.ts).
 */

export type Scope = 'app' | 'inbox' | 'global';
export type ActionId =
  | 'search' | 'newObject' | 'newTab' | 'closeTab' | 'reopenTab' | 'copyLink' | 'back' | 'forward' | 'shortcuts' | 'sidebar' | 'launcher' | 'dictate'
  | 'inboxNext' | 'inboxPrev' | 'inboxType' | 'inboxLink' | 'inboxArchive' | 'inboxCapture';

export interface ActionDef { id: ActionId; scope: Scope; label: string; keys: string }

/** fn (🌐) on its own: WebKit never shows it to the page, so it comes from src-tauri/src/fn_key.rs. */
export const FN = 'Fn';
const FN_ACTIONS: readonly ActionId[] = ['launcher', 'dictate'];

export const ACTIONS: readonly ActionDef[] = [
  { id: 'search', scope: 'app', label: 'Search or create', keys: 'Mod+KeyK' },
  { id: 'newObject', scope: 'app', label: 'New object', keys: 'Mod+KeyN' },
  { id: 'newTab', scope: 'app', label: 'New tab', keys: 'Mod+KeyT' },
  { id: 'closeTab', scope: 'app', label: 'Close the tab', keys: 'Mod+KeyW' },
  { id: 'reopenTab', scope: 'app', label: 'Reopen the last closed tab', keys: 'Mod+Shift+KeyT' }, // gitleaks:allow (a key combo, not a secret)
  { id: 'copyLink', scope: 'app', label: 'Copy a link to the open object', keys: 'Mod+KeyL' },
  { id: 'back', scope: 'app', label: 'Go back', keys: 'Mod+BracketLeft' },
  { id: 'forward', scope: 'app', label: 'Go forward', keys: 'Mod+BracketRight' },
  // The sheet of every shortcut (components/shortcuts). ⌘/ is free in the editor and the system, as in many apps.
  { id: 'shortcuts', scope: 'app', label: 'Keyboard shortcuts', keys: 'Mod+Slash' },
  { id: 'sidebar', scope: 'app', label: 'Show or hide the sidebar', keys: 'Mod+Backslash' },
  { id: 'launcher', scope: 'global', label: 'Launcher, from any app', keys: 'Mod+Alt+KeyA' },
  // Held to talk (a tap keeps listening): one hand, and no editor or system shortcut uses it.
  { id: 'dictate', scope: 'app', label: 'Dictate', keys: 'Mod+Shift+KeyD' }, // gitleaks:allow (a key combo, not a secret)
  { id: 'inboxNext', scope: 'inbox', label: 'Next item', keys: 'KeyJ' },
  { id: 'inboxPrev', scope: 'inbox', label: 'Previous item', keys: 'KeyK' },
  { id: 'inboxType', scope: 'inbox', label: 'File it under a type', keys: 'KeyT' },
  { id: 'inboxLink', scope: 'inbox', label: 'Link it to a note', keys: 'KeyL' },
  { id: 'inboxArchive', scope: 'inbox', label: 'Archive the item', keys: 'KeyE' },
  { id: 'inboxCapture', scope: 'inbox', label: 'Capture something new', keys: 'KeyN' },
];
const DEF = Object.fromEntries(ACTIONS.map((a) => [a.id, a])) as Record<ActionId, ActionDef>;

export const isMac = (userAgent: string = navigator.userAgent): boolean => /Mac/.test(userAgent);

// Off a Mac the launcher takes the Windows key, as Rust registers it at start (src-tauri/src/launcher.rs):
// Ctrl+Alt is AltGr on many layouts, so Ctrl+Alt+A would swallow a letter like ą.
function defaultOf(id: ActionId): string {
  return id === 'launcher' && !isMac() ? 'Super+Alt+KeyA' : DEF[id].keys;
}

// The system's and the editor's (copy, paste, undo, select all, quit, hide, minimize, bold,
// italic, underline, find in the note, fold a section, rewrite the selection), and the fixed ones: ⌘1–9 switch tabs, ⌘↵ opens a result in a new tab.
const RESERVED_EDIT = new Set(['C', 'V', 'X', 'Z', 'A', 'Q', 'H', 'M', 'B', 'I', 'U', 'F', 'J'].map((k) => `Mod+Key${k}`).concat('Mod+Shift+KeyZ', 'Mod+Period'));
const RESERVED_TABS = /^Mod\+(Digit[1-9]|Enter)$/;

// ── the store ───────────────────────────────────────────────────────────────
const STORE_KEY = 'annoto-keymap';
type Overrides = Partial<Record<ActionId, string>>;

function read(): Overrides {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    // Only known actions with string combos: the storage is not trusted.
    return Object.fromEntries(Object.entries(parsed).filter(([id, v]) => id in DEF && typeof v === 'string')) as Overrides;
  } catch {
    return {};
  }
}

let overrides: Overrides = read();
const listeners = new Set<() => void>();

function commit(next: Overrides): void {
  overrides = next;
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(next));
  } catch {
    /* storage blocked: the choice lasts until reload */
  }
  listeners.forEach((l) => l());
}

export function keysFor(id: ActionId): string {
  return overrides[id] ?? defaultOf(id);
}

export function defaultKeys(id: ActionId): string {
  return defaultOf(id);
}

export function isDefault(id: ActionId): boolean {
  return overrides[id] === undefined;
}

/** Sets an action's combo; null puts the default back. */
export function setKeys(id: ActionId, combo: string | null): void {
  const rest = Object.fromEntries(Object.entries(overrides).filter(([k]) => k !== id)) as Overrides;
  commit(combo === null || combo === defaultOf(id) ? rest : { ...rest, [id]: combo });
}

/** Every action back to its default. */
export function resetKeys(): void {
  commit({});
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Re-renders when any shortcut changes; returns the lookup. */
export function useKeymap(): (id: ActionId) => string {
  useSyncExternalStore(subscribe, () => overrides);
  return keysFor;
}

// ── combos ──────────────────────────────────────────────────────────────────
const MODIFIER_CODES = /^(Meta|Control|Alt|Shift|OS)(Left|Right)?$/;

/** The physical key; from the character when an event carries no code (a synthetic one). */
function codeOf(e: KeyboardEvent): string {
  if (e.code) return e.code;
  if (/^[a-z]$/i.test(e.key)) return `Key${e.key.toUpperCase()}`;
  if (/^[0-9]$/.test(e.key)) return `Digit${e.key}`;
  return e.key ?? '';
}

type Held = Pick<KeyboardEvent, 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>;

function modsOf(e: Held, mac: boolean): string[] {
  const mod = mac ? e.metaKey || e.ctrlKey : e.ctrlKey;
  return [mod ? 'Mod' : null, !mac && e.metaKey ? 'Super' : null, e.altKey ? 'Alt' : null, e.shiftKey ? 'Shift' : null]
    .filter((m): m is string => m !== null);
}

/** A key press as a combo; null while only modifiers are down. */
export function comboOf(e: KeyboardEvent, mac: boolean = isMac()): string | null {
  const code = codeOf(e);
  if (!code || MODIFIER_CODES.test(code) || MODIFIER_CODES.test(e.key ?? '')) return null;
  return [...modsOf(e, mac), code].join('+');
}

export function matches(e: KeyboardEvent, combo: string): boolean {
  return comboOf(e) === combo;
}

const KEY_LABELS: Record<string, string> = {
  Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Semicolon: ';', Quote: "'", Backquote: '`',
  BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=', Enter: '↵', Space: 'Space', Backspace: '⌫',
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Escape: 'Esc', Tab: 'Tab', Fn: 'fn',
  Arrows: '←↑↓→', // any arrow key, in the shortcut sheet
};

function keyLabel(code: string): string {
  return code.replace(/^Key|^Digit|^Numpad/, '').replace(/^(\w+)$/, (k) => KEY_LABELS[k] ?? k);
}

function modifierNames(mac: boolean): Record<string, string> {
  return mac ? { Mod: '⌘', Alt: '⌥', Shift: '⇧' } : { Mod: 'Ctrl', Super: 'Win', Alt: 'Alt', Shift: 'Shift' };
}

/** A combo as keycaps: ['⌘', '⇧', 'K'] on a Mac, ['Ctrl', 'Shift', 'K'] elsewhere. */
export function comboParts(combo: string, mac: boolean): string[] {
  const parts = combo.split('+');
  const code = parts.pop() ?? '';
  const names = modifierNames(mac);
  return [...parts.map((p) => names[p] ?? p), keyLabel(code)];
}

/** The modifiers held right now, as keycaps (the field shows them while it listens). */
export function heldParts(e: Held, mac: boolean): string[] {
  const names = modifierNames(mac);
  return modsOf(e, mac).map((m) => names[m]);
}

/** ⌘⌥A on a Mac; Ctrl+Shift+K or Win+Alt+A elsewhere. */
export function formatCombo(combo: string, mac: boolean): string {
  const parts = comboParts(combo, mac);
  return mac ? parts.join('') : parts.join('+');
}

/** A combo as tauri-plugin-global-shortcut reads it: Mod is ⌘ on a Mac and Ctrl elsewhere, Super the Windows key; null for fn, which it can't take. */
export function toAccelerator(combo: string): string | null {
  if (combo === FN) return null;
  const names: Record<string, string> = { Mod: 'CommandOrControl', Super: 'super', Alt: 'alt', Shift: 'shift' };
  return combo.split('+').map((p) => names[p] ?? p).join('+');
}

/** Why `combo` cannot be `id`'s shortcut, or null when it can. */
export function validate(id: ActionId, combo: string): string | null {
  const { scope } = DEF[id];
  const mods = combo.split('+').slice(0, -1);
  if (combo === FN) return FN_ACTIONS.includes(id) ? clash(id, combo) : 'fn on its own is for the launcher and dictation';
  if (scope === 'inbox' && mods.length > 0) return 'One key, no ⌘ ⌥ ⇧';
  if (scope === 'app' && !mods.includes('Mod')) return 'Needs ⌘ or Ctrl';
  if (scope === 'global' && mods.every((m) => m === 'Shift')) return 'Needs ⌘ or ⌥';
  if (RESERVED_EDIT.has(combo)) return 'Reserved for copy, paste and editing';
  if (RESERVED_TABS.test(combo)) return 'Reserved for switching tabs';
  return clash(id, combo);
}

/** Another action with the same keys where both work. The launcher's also fire inside Annoto: they clash with the app's too. */
function clash(id: ActionId, combo: string): string | null {
  const rivals = DEF[id].scope === 'inbox' ? ['inbox'] : ['app', 'global'];
  const taken = ACTIONS.find((a) => a.id !== id && rivals.includes(a.scope) && keysFor(a.id) === combo);
  return taken ? `Already used for ${taken.label}` : null;
}
