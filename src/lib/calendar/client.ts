import { invoke } from '@tauri-apps/api/core';

/** A calendar as Rust shows it to the webview: never its link (src-tauri/src/calendars.rs). */
export interface CalendarView {
  id: string;
  name: string;
  color: string;
  /** The link's host, so the person can tell calendars apart. */
  host: string;
  address: string | null;
}

export interface CalendarPatch {
  name: string;
  color: string;
  address: string | null;
  /** A new link for the same calendar ("Change link"). */
  url?: string;
}

/** The Rust side of calendars; a fake in tests. Errors arrive as readable strings. */
export interface CalendarClient {
  list(): Promise<CalendarView[]>;
  probe(url: string): Promise<string>;
  add(url: string, name: string, color: string, address: string | null): Promise<CalendarView>;
  update(id: string, patch: CalendarPatch): Promise<CalendarView>;
  remove(id: string): Promise<void>;
  fetch(id: string): Promise<string>;
}

export const tauriCalendarClient: CalendarClient = {
  list: () => invoke('calendars_list'),
  probe: (url) => invoke('calendar_probe', { url }),
  add: (url, name, color, address) => invoke('calendar_add', { url, name, color, address }),
  update: (id, patch) => invoke('calendar_update', { id, name: patch.name, color: patch.color, address: patch.address, url: patch.url ?? null }),
  remove: (id) => invoke('calendar_remove', { id }),
  fetch: (id) => invoke('calendar_fetch', { id }),
};

// ponytail: calendar links live with the desktop app's Rust side; the web build fetches no calendars
// until the server learns to (self-hosting step after sync).
const desktopOnly = (): Promise<never> => Promise.reject(new Error('Calendars work in the desktop app for now'));

/** Calendars in the self-hosted web build: none yet. */
export const webCalendarClient: CalendarClient = {
  list: async () => [],
  probe: desktopOnly,
  add: desktopOnly,
  update: desktopOnly,
  remove: desktopOnly,
  fetch: desktopOnly,
};
