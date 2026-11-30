import { createContext, useContext, type ReactNode } from 'react';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import type { ListenState, ListenStore } from './useListenStore';

const none = async () => {};

/** No provider (a test, a view rendered on its own): recording is not available. */
const EMPTY: ListenStore = createStore<ListenState>(() => ({
  supported: false, model: { state: 'missing' }, summaryModel: { state: 'missing' }, summarizing: null, summaryError: null, permissions: { mic: 'none', call: 'none' }, callAudio: 'never', check: null, status: 'idle', noteId: null, noteTitle: null, startedAt: null, endsAt: null,
  lines: [], live: {}, warning: null, deferred: false, history: [], railHidden: false, finished: null, error: null,
  init: none, start: none, stop: none, retryModel: none, askMicAgain: none, summarize: none, dismissFinished: () => {}, setRailHidden: () => {}, recheck: none, setCallAudio: () => {}, runCheck: none, tick: () => {},
}));

const Ctx = createContext<ListenStore | null>(null);

export function ListenProvider({ store, children }: { store: ListenStore; children: ReactNode }) {
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export function useListenSelector<T>(selector: (s: ListenState) => T): T {
  return useStore(useContext(Ctx) ?? EMPTY, selector);
}

export function useListenStoreApi(): ListenStore {
  return useContext(Ctx) ?? EMPTY;
}
