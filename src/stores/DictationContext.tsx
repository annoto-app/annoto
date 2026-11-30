import { createContext, useContext, type ReactNode } from 'react';
import { useStore } from 'zustand';
import { webDictationClient } from '../lib/dictation/client';
import { createDictationStore, type DictationState, type DictationStore } from './useDictationStore';

/** No provider (a test, a view rendered on its own): dictation says it works in the desktop app. */
const EMPTY: DictationStore = createDictationStore(webDictationClient);

const Ctx = createContext<DictationStore | null>(null);

export function DictationProvider({ store, children }: { store: DictationStore; children: ReactNode }) {
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export function useDictationSelector<T>(selector: (s: DictationState) => T): T {
  return useStore(useContext(Ctx) ?? EMPTY, selector);
}

export function useDictationStoreApi(): DictationStore {
  return useContext(Ctx) ?? EMPTY;
}
