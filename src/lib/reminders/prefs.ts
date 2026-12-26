import { useSyncExternalStore } from 'react';
import { addDays } from '../date/day';
import { isTime } from '../tasks/time';

// This device's reminder settings (settings stay per device): on or off, and whether the first-use explanation
// was answered.
const ON_KEY = 'annoto.reminders.on';
const INTRODUCED_KEY = 'annoto.reminders.introduced';
// "Not now" on that explanation: the day it may ask again.
const ASK_FROM_KEY = 'annoto.reminders.askFrom';
const ASK_AGAIN_DAYS = 7;
// The Home's morning nudge (homeNudge.ts): on unless turned off, and its time of day.
const NUDGE_ON_KEY = 'annoto.reminders.homeNudge';
const NUDGE_AT_KEY = 'annoto.reminders.homeNudgeAt';
export const DEFAULT_NUDGE_AT = '09:00';

const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const save = (key: string, value: string): void => {
  try {
    localStorage.setItem(key, value);
  } catch (e) {
    console.warn('Annoto could not save a reminder setting.', e);
  }
};

const listeners = new Set<() => void>();
const changed = (): void => listeners.forEach((l) => l());
const subscribe = (cb: () => void): (() => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};

// ponytail: read from storage each time; a storage that refuses writes keeps the defaults (on, not introduced).
export const remindersOn = (): boolean => read(ON_KEY) !== '0';
export const remindersIntroduced = (): boolean => read(INTRODUCED_KEY) === '1';

export const homeNudgeOn = (): boolean => read(NUDGE_ON_KEY) !== '0';
export const homeNudgeAt = (): string => {
  const at = read(NUDGE_AT_KEY);
  return at && isTime(at) ? at : DEFAULT_NUDGE_AT;
};

export function setHomeNudgeOn(next: boolean): void {
  save(NUDGE_ON_KEY, next ? '1' : '0');
  changed();
}

/** A time that is not HH:MM (a cleared field) is ignored: the nudge keeps its time. */
export function setHomeNudgeAt(at: string): void {
  if (!isTime(at)) return;
  save(NUDGE_AT_KEY, at);
  changed();
}

export function useHomeNudgeOn(): boolean {
  return useSyncExternalStore(subscribe, homeNudgeOn);
}

export function useHomeNudgeAt(): string {
  return useSyncExternalStore(subscribe, homeNudgeAt);
}

export function setRemindersOn(next: boolean): void {
  save(ON_KEY, next ? '1' : '0');
  changed();
}

export function markRemindersIntroduced(): void {
  save(INTRODUCED_KEY, '1');
  changed();
}

/** Not answered, only put off: the explanation comes back in a week. Reminders stay as they are. */
export function askAboutRemindersLater(today: string): void {
  save(ASK_FROM_KEY, addDays(today, ASK_AGAIN_DAYS));
  changed();
}

/** The day the explanation may show again (YYYY-MM-DD); empty when it was never put off. */
export function useRemindersAskFrom(): string {
  return useSyncExternalStore(subscribe, () => read(ASK_FROM_KEY) ?? '');
}

export function useRemindersOn(): boolean {
  return useSyncExternalStore(subscribe, remindersOn);
}

export function useRemindersIntroduced(): boolean {
  return useSyncExternalStore(subscribe, remindersIntroduced);
}
