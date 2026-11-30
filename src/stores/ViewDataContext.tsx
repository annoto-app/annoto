import { createContext, useContext, type ReactNode } from 'react';
import type { ObjectViewData } from './useViewData';

const Ctx = createContext<ObjectViewData | null>(null);

export function ObjectViewDataProvider({ value, children }: { value: ObjectViewData; children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useObjectViewData(): ObjectViewData {
  const v = useContext(Ctx);
  if (!v) throw new Error('useObjectViewData must be used within ObjectViewDataProvider');
  return v;
}
