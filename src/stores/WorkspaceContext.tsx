import { createContext, useContext, type ReactNode } from 'react';
import type { WorkspaceStore, WorkspaceState } from './useWorkspaceStore';
import { useWorkspace } from './useWorkspaceStore';

const Ctx = createContext<WorkspaceStore | null>(null);

export function WorkspaceProvider({ store, children }: { store: WorkspaceStore; children: ReactNode }) {
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export function useWorkspaceSelector<T>(selector: (s: WorkspaceState) => T): T {
  const store = useContext(Ctx);
  if (!store) throw new Error('WorkspaceProvider missing');
  return useWorkspace(store, selector);
}

export function useWorkspaceStoreApi(): WorkspaceStore {
  const store = useContext(Ctx);
  if (!store) throw new Error('WorkspaceProvider missing');
  return store;
}
