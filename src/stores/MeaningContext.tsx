import { createContext, useContext, type ReactNode } from 'react';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import type { MeaningState, MeaningStore } from './useMeaningStore';

const none = async () => {};

/** No provider (a test, a view rendered on its own): search by meaning is not available. */
const EMPTY: MeaningStore = createStore<MeaningState>(() => ({
  model: null, size: { notes: 0, bytes: 0 }, waiting: 0, error: null,
  init: none, download: none, stop: none, remove: none, rebuild: none, pass: none, near: async () => null, alike: async () => [],
}));

const Ctx = createContext<MeaningStore | null>(null);

export function MeaningProvider({ store, children }: { store: MeaningStore | null; children: ReactNode }) {
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export function useMeaningSelector<T>(selector: (s: MeaningState) => T): T {
  return useStore(useContext(Ctx) ?? EMPTY, selector);
}

export function useMeaningStoreApi(): MeaningStore {
  return useContext(Ctx) ?? EMPTY;
}
