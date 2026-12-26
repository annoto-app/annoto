import { createContext, useContext, type ReactNode } from 'react';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import type { CalendarState, CalendarStore } from './useCalendarStore';
import { EMPTY_MEMORY } from '../lib/calendar/meetingPeople';

const none = async () => {};

/** No provider (a test, a view rendered on its own): no calendars, nothing to do. */
const EMPTY: CalendarStore = createStore<CalendarState>(() => ({
  calendars: [], statuses: {}, days: {}, noteLinks: {}, memory: EMPTY_MEMORY,
  load: none, loadDay: none, loadDays: none, refresh: none, refreshAll: none, refreshIfStale: none, linkNote: none,
  rememberPerson: none, refuseProposal: none, leaveOut: none,
  probe: async () => { throw new Error('No calendars here'); },
  add: none, update: none, remove: none, nextColor: () => 'blue',
}));

const Ctx = createContext<CalendarStore | null>(null);

export function CalendarProvider({ store, children }: { store: CalendarStore; children: ReactNode }) {
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export function useCalendarSelector<T>(selector: (s: CalendarState) => T): T {
  return useStore(useContext(Ctx) ?? EMPTY, selector);
}

export function useCalendarStoreApi(): CalendarStore {
  return useContext(Ctx) ?? EMPTY;
}
