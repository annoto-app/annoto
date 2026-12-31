import { createStore } from 'zustand/vanilla';
import { occurrenceDays, type CalendarRepo, type CalendarStatus } from '../lib/db/CalendarRepo';
import type { CalendarClient, CalendarPatch, CalendarView } from '../lib/calendar/client';
import type { Occurrence } from '../lib/calendar/types';
import { EMPTY_MEMORY, type AttendeeMemory } from '../lib/calendar/meetingPeople';
import { NotACalendarError, parseHere, type CalendarParser } from '../lib/calendar/parse';
import { TYPE_COLORS } from '../lib/typeColor';

const DAY_MS = 86_400_000;
/** Occurrences are kept from 90 days back to a year ahead of each fetch (spec §4.2). */
const WINDOW_BACK_DAYS = 90;
const WINDOW_AHEAD_DAYS = 365;
/** Calendars refresh every 15 minutes while the window is shown (spec 2026-10-19 §4.2). */
export const CALENDAR_REFRESH_MS = 15 * 60_000;
/** New calendars take blue, then green, then the rest of the type palette (spec §4.1). */
const COLOR_ORDER = ['blue', 'green', ...TYPE_COLORS.filter((c) => c !== 'blue' && c !== 'green')];

export interface CalendarState {
  calendars: CalendarView[];
  statuses: Record<string, CalendarStatus>;
  /** Occurrences by local day, loaded on demand and reloaded after every refresh. */
  days: Record<string, Occurrence[]>;
  /** Occurrence identity → its Meeting note (spec §4.5), kept out of the notes. */
  noteLinks: Record<string, string>;
  linkNote(eventKey: string, objectId: string): Promise<void>;
  /** The person's answers about who attendees are (meeting people §4.4), kept out of the notes. */
  memory: AttendeeMemory;
  rememberPerson(key: string, personId: string): Promise<void>;
  refuseProposal(key: string, personId: string | null): Promise<void>;
  leaveOut(noteId: string, key: string): Promise<void>;
  load(): Promise<void>;
  loadDay(day: string): Promise<void>;
  /** The days a view shows, read at once. */
  loadDays(days: readonly string[]): Promise<void>;
  refresh(id: string): Promise<void>;
  refreshAll(): Promise<void>;
  /** Refresh when a calendar was never fetched or not for `maxAgeMs` (the window coming back). */
  refreshIfStale(maxAgeMs: number): Promise<void>;
  /** Read a link before saving it; throws an Error the panel can show. */
  probe(url: string): Promise<{ name: string | null; address: string | null; count: number }>;
  add(input: { url: string; name: string; color: string; address: string | null }): Promise<void>;
  update(id: string, patch: CalendarPatch): Promise<void>;
  remove(id: string): Promise<void>;
  /** The colour a new calendar gets: the first of the order not in use. */
  nextColor(): string;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Calendars and their cached meetings (spec 2026-10-19 LifeOS piece 2 §4.2, §5). */
export function createCalendarStore(repo: CalendarRepo, client: CalendarClient, deps: { now(): Date; parse?: CalendarParser }) {
  const parse = deps.parse ?? parseHere;
  return createStore<CalendarState>((set, get) => {
    const window = () => {
      const now = deps.now().getTime();
      return { from: new Date(now - WINDOW_BACK_DAYS * DAY_MS), to: new Date(now + WINDOW_AHEAD_DAYS * DAY_MS) };
    };

    const exists = (id: string) => get().calendars.some((c) => c.id === id);

    async function fetchOne(id: string): Promise<void> {
      const at = deps.now().toISOString();
      try {
        const text = await client.fetch(id);
        const address = get().calendars.find((c) => c.id === id)?.address ?? null;
        const { occurrences } = await parse(text, { calendarId: id, address, ...window() });
        // Removed while it was fetched or parsed: write nothing back.
        if (exists(id)) await repo.replace(id, occurrences, at);
      } catch (e) {
        if (exists(id)) await repo.recordFailure(id, message(e), at);
      }
    }

    /** The occurrences of each of `days`, from one query over them all. */
    async function readDays(days: readonly string[]): Promise<Record<string, Occurrence[]>> {
      if (days.length === 0) return {};
      const sorted = [...days].sort();
      const found = (await repo.between(sorted[0], sorted[sorted.length - 1])).map((occ) => ({ occ, span: occurrenceDays(occ) }));
      return Object.fromEntries(days.map((day) => [day, found.filter(({ span }) => span[0] <= day && span[1] >= day).map(({ occ }) => occ)]));
    }

    /** Statuses and every day already on screen, read again from the cache; days loaded meanwhile stay. */
    async function reread(): Promise<void> {
      const statuses = Object.fromEntries((await repo.statuses()).map((s) => [s.calendarId, s]));
      const reloaded = await readDays(Object.keys(get().days));
      set((s) => ({ statuses, days: { ...s.days, ...reloaded } }));
    }

    // One refresh at a time: the timer and ↻ share a run in progress.
    let running: Promise<void> | null = null;

    return {
      calendars: [],
      statuses: {},
      days: {},
      noteLinks: {},
      memory: EMPTY_MEMORY,
      load: async () => {
        const calendars = await client.list();
        // Rows of calendars that are gone (a removal that raced a refresh) are dropped here.
        await repo.prune(calendars.map((c) => c.id));
        set({ calendars, noteLinks: await repo.noteLinks(), memory: await repo.attendeeMemory() });
        await reread();
      },
      linkNote: async (eventKey, objectId) => {
        await repo.linkNote(eventKey, objectId);
        set((s) => ({ noteLinks: { ...s.noteLinks, [eventKey]: objectId } }));
      },
      rememberPerson: async (key, personId) => {
        await repo.rememberPerson(key, personId);
        set({ memory: await repo.attendeeMemory() });
      },
      refuseProposal: async (key, personId) => {
        await repo.refuseProposal(key, personId);
        set({ memory: await repo.attendeeMemory() });
      },
      leaveOut: async (noteId, key) => {
        await repo.leaveOut(noteId, key);
        set({ memory: await repo.attendeeMemory() });
      },
      loadDay: async (day) => {
        const occurrences = await repo.onDay(day);
        set((s) => ({ days: { ...s.days, [day]: occurrences } }));
      },
      loadDays: async (days) => {
        const read = await readDays(days);
        set((s) => ({ days: { ...s.days, ...read } }));
      },
      refresh: async (id) => {
        await fetchOne(id);
        await reread();
      },
      refreshAll: () => {
        running ??= (async () => {
          try {
            for (const id of get().calendars.map((c) => c.id)) {
              if (exists(id)) await fetchOne(id);
            }
            await reread();
          } finally {
            running = null;
          }
        })();
        return running;
      },
      refreshIfStale: async (maxAgeMs) => {
        const now = deps.now().getTime();
        const { calendars, statuses } = get();
        if (calendars.some((c) => !statuses[c.id] || now - Date.parse(statuses[c.id].lastAttemptAt) > maxAgeMs)) await get().refreshAll();
      },
      probe: async (url) => {
        let text: string;
        try {
          text = await client.probe(url);
        } catch (e) {
          throw new Error(message(e), { cause: e });
        }
        try {
          const { name, address, occurrences } = await parse(text, { calendarId: 'probe', address: null, ...window() });
          return { name, address, count: occurrences.length };
        } catch (e) {
          throw e instanceof NotACalendarError ? e : new Error('Not a calendar file', { cause: e });
        }
      },
      add: async ({ url, name, color, address }) => {
        const view = await client.add(url, name, color, address);
        set((s) => ({ calendars: [...s.calendars, view] }));
        await get().refresh(view.id);
      },
      update: async (id, patch) => {
        const before = get().calendars.find((c) => c.id === id);
        const view = await client.update(id, patch);
        set((s) => ({ calendars: s.calendars.map((c) => (c.id === id ? view : c)) }));
        // A new link, or a new address (it decides which declined meetings hide), needs a fresh read.
        if (patch.url || (before?.address ?? null) !== (view.address ?? null)) await get().refresh(id);
      },
      remove: async (id) => {
        await client.remove(id);
        await repo.remove(id);
        set((s) => ({
          calendars: s.calendars.filter((c) => c.id !== id),
          statuses: Object.fromEntries(Object.entries(s.statuses).filter(([k]) => k !== id)),
          days: Object.fromEntries(Object.entries(s.days).map(([d, occ]) => [d, occ.filter((o) => o.calendarId !== id)])),
        }));
      },
      nextColor: () => {
        const used = new Set(get().calendars.map((c) => c.color));
        return COLOR_ORDER.find((c) => !used.has(c)) ?? COLOR_ORDER[get().calendars.length % COLOR_ORDER.length];
      },
    };
  });
}

export type CalendarStore = ReturnType<typeof createCalendarStore>;
