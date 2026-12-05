import { createContext, useContext, type ReactNode } from 'react';
import { useStore } from 'zustand';
import type { FeedState, FeedStore } from './useFeedStore';

const Ctx = createContext<FeedStore | null>(null);

export function FeedProvider({ store, children }: { store: FeedStore; children: ReactNode }) {
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export function useFeedSelector<T>(selector: (s: FeedState) => T): T {
  const store = useContext(Ctx);
  if (!store) throw new Error('FeedProvider missing');
  return useStore(store, selector);
}

/** The feed store, or null outside a FeedProvider (a view that can do without the Home's feed). */
export function useOptionalFeedStore(): FeedStore | null {
  return useContext(Ctx);
}

export function useFeedStoreApi(): FeedStore {
  const store = useContext(Ctx);
  if (!store) throw new Error('FeedProvider missing');
  return store;
}
