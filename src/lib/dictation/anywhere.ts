import { invoke } from '@tauri-apps/api/core';
import { emitTo, listen } from '@tauri-apps/api/event';
import { useSyncExternalStore } from 'react';
import { FN, keysFor, toAccelerator } from '../keymap/keymap';
import { capturingKeys, type FnKey } from '../keymap/fnKey';
import type { DictationStyle } from './client';
import { focusedTarget } from './targets';
import type { DictationStore, DictationTarget, PillView } from '../../stores/useDictationStore';

/**
 * Dictation in any app (src-tauri/src/anywhere.rs): the dictate shortcut held system-wide. Its
 * presses come to the main window, the text goes to the app in front with a paste, and the
 * floating panel (dictation-hud.html) shows the pill there.
 */
const STORE_KEY = 'annoto.dictation.anywhere';
export const HUD_STATE = 'dictation://hud-state';
export const HUD_ACTION = 'dictation://hud-action';

/** The app in front when the shortcut went down: macOS bundle id or Windows program file (`slack.exe`), and name. */
export interface FrontApp {
  id: string | null;
  name: string | null;
}

export interface AnywhereKey {
  pressed: boolean;
  /** Annoto's main window had the keyboard: the text goes to its caret, as without this setting. */
  inAnnoto: boolean;
  app: FrontApp | null;
}

const listeners = new Set<() => void>();
const read = (): boolean => { try { return localStorage.getItem(STORE_KEY) === '1'; } catch { return false; } };
let on = read();

export const anywhereOn = (): boolean => on;
export function useAnywhereOn(): boolean {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, anywhereOn);
}

const onWindows = (): boolean => /Windows/.test(navigator.userAgent);

/** Registers (or lets go of) the shortcut system-wide; rejects when another app holds it. fn registers nothing: it is always watched. */
export async function setAnywhere(next: boolean): Promise<void> {
  await invoke('dictation_anywhere', { accelerator: next ? toAccelerator(keysFor('dictate')) : null });
  on = next;
  try { localStorage.setItem(STORE_KEY, next ? '1' : '0'); } catch { /* the setting holds until the app closes */ }
  listeners.forEach((l) => l());
}

/** At start: the setting, if on, takes its keys again; taken by another app since, it turns off. */
export async function restoreAnywhere(): Promise<void> {
  if (!on) return;
  try {
    await setAnywhere(true);
  } catch (e) {
    console.warn('Dictation in any app is off: its shortcut is taken.', e);
    on = false;
    listeners.forEach((l) => l());
  }
}

/** The dictate keys are changing to `combo` (Settings › Keyboard): the system-wide ones move first. */
export async function moveAnywhereKeys(combo: string): Promise<void> {
  if (on) await invoke('dictation_anywhere', { accelerator: toAccelerator(combo) });
}

export async function suspendAnywhereKeys(suspended: boolean): Promise<void> {
  if (on) await invoke('dictation_anywhere_suspend', { suspended });
}

/** Whether Annoto may type into other apps (macOS Accessibility; always on Windows); `ask` shows the system's prompt. */
export const canType = (ask: boolean): Promise<boolean> => invoke('dictation_can_type', { ask });

export const onAnywhereKey = (cb: (key: AnywhereKey) => void) => listen<AnywhereKey>('dictation://anywhere', (e) => cb(e.payload));
export const onAnywhereEscape = (cb: () => void) => listen('dictation://escape', () => cb());
export const showHud = (visible: boolean): Promise<void> => invoke('dictation_hud', { visible });
export const sendHud = (view: PillView): Promise<void> => emitTo('dictation-hud', HUD_STATE, view);

/** Chat apps get a casual message, mail apps an email; everything else is written as notes.
 *  ponytail: known macOS bundle ids and Windows program files; a browser tab (web Gmail, web Slack) reads as notes. */
const CHAT = [
  'com.tinyspeck.slackmacgap', 'com.apple.MobileSMS', 'net.whatsapp.WhatsApp', 'desktop.WhatsApp', 'ru.keepcoder.Telegram', 'org.telegram.desktop', 'com.hnc.Discord', 'com.microsoft.teams2', 'com.microsoft.teams', 'org.whispersystems.signal-desktop', 'com.facebook.archon',
  'slack.exe', 'ms-teams.exe', 'teams.exe', 'discord.exe', 'telegram.exe', 'signal.exe', 'whatsapp.exe',
];
const MAIL = [
  'com.apple.mail', 'com.microsoft.Outlook', 'com.readdle.smartemail-Mac', 'com.superhuman.electron', 'it.bloop.airmail2', 'com.mimestream.Mimestream', 'org.mozilla.thunderbird',
  'outlook.exe', 'olk.exe', 'thunderbird.exe', 'mailbird.exe',
];

export function styleFor(appId: string | null | undefined): DictationStyle {
  if (appId && CHAT.includes(appId)) return 'message';
  if (appId && MAIL.includes(appId)) return 'email';
  return 'notes';
}

/** Only copied: on macOS Annoto may not type (Accessibility); on Windows the app in front refused the
 *  keys (it runs as administrator). */
const copiedNotice = (mac: boolean): string => (mac
  ? 'Copied: paste it with ⌘V. To have it typed for you, allow Annoto in System Settings › Privacy & Security › Accessibility.'
  : "Copied: paste it with Ctrl+V. This app didn't take Annoto's typing.");

/** The app in front: the text is pasted there as if typed; only copied when Annoto may not type. */
export function appTarget(
  app: FrontApp | null,
  paste: (text: string) => Promise<'pasted' | 'copied'> = (text) => invoke('dictation_paste', { text }),
  mac: boolean = !onWindows(),
): DictationTarget {
  return {
    before: '',
    selection: '',
    style: styleFor(app?.id),
    away: true,
    insert: async (text) => {
      try {
        return (await paste(text)) === 'pasted' ? true : { notice: copiedNotice(mac) };
      } catch {
        return false;
      }
    },
  };
}

/**
 * fn as the dictate key: held to talk, like the shortcut. In Annoto always; in another app with
 * dictation in any app on. fn joined by another key (fn+← is Home) drops the dictation it started.
 */
export function fnDictation(store: DictationStore, fallback: () => DictationTarget): (key: FnKey) => void {
  let ours = false; // this fn press went to dictation
  let started = false; // …and started one (rather than ending one already going)
  return ({ state, inAnnoto, app }) => {
    const s = store.getState();
    if (state === 'down') {
      ours = keysFor('dictate') === FN && !capturingKeys() && (inAnnoto || anywhereOn());
      if (!ours) return;
      started = s.phase === 'idle';
      s.press(inAnnoto ? (focusedTarget() ?? fallback()) : appTarget(app));
      return;
    }
    if (!ours) return;
    ours = false;
    if (state === 'up') s.release();
    else if (started) s.cancel();
  };
}
