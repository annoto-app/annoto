import { useSyncExternalStore } from 'react';

// This device's reminder settings (settings stay per device): on or off, and whether the first-use explanation
// was answered.
const ON_KEY = 'annoto.reminders.on';
const INTRODUCED_KEY = 'annoto.reminders.introduced';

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

export function setRemindersOn(next: boolean): void {
  save(ON_KEY, next ? '1' : '0');
  changed();
}

export function markRemindersIntroduced(): void {
  save(INTRODUCED_KEY, '1');
  changed();
}

export function useRemindersOn(): boolean {
  return useSyncExternalStore(subscribe, remindersOn);
}

export function useRemindersIntroduced(): boolean {
  return useSyncExternalStore(subscribe, remindersIntroduced);
}
