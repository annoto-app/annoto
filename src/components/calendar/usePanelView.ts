import { useCallback, useState } from 'react';
import { DUE_FILTERS, GROUP_BYS, type DueFilter, type GroupBy } from '../../lib/plan/groups';
import type { PanelView } from './PlanPanel';

// How To plan is grouped and filtered, and which groups are folded: per device, like the Calendar's view. The filter
// words are not kept.
const KEY = 'annoto-plan-list';

interface Stored { groupBy: GroupBy; show: DueFilter; folded: string[] }

function read(): PanelView {
  const view: PanelView = { groupBy: 'due', show: 'all', query: '', folded: new Set() };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Stored> | null;
    if (!raw || typeof raw !== 'object') return view;
    return {
      ...view,
      groupBy: GROUP_BYS.some((g) => g.id === raw.groupBy) ? raw.groupBy! : view.groupBy,
      show: DUE_FILTERS.some((f) => f.id === raw.show) ? raw.show! : view.show,
      folded: new Set(Array.isArray(raw.folded) ? raw.folded.filter((k): k is string => typeof k === 'string') : []),
    };
  } catch {
    return view;
  }
}

function write(view: PanelView): void {
  const stored: Stored = { groupBy: view.groupBy, show: view.show, folded: [...view.folded] };
  try { localStorage.setItem(KEY, JSON.stringify(stored)); } catch { /* holds until the app closes */ }
}

/** The list's view, a setter that keeps it, and a toggle that folds or opens a group. */
export function usePanelView(): [PanelView, (patch: Partial<PanelView>) => void, (key: string) => void] {
  const [view, setState] = useState(read);
  const set = useCallback((patch: Partial<PanelView>) => setState((v) => {
    const next = { ...v, ...patch };
    write(next);
    return next;
  }), []);
  const fold = useCallback((key: string) => setState((v) => {
    const folded = new Set(v.folded);
    if (folded.has(key)) folded.delete(key);
    else folded.add(key);
    const next = { ...v, folded };
    write(next);
    return next;
  }), []);
  return [view, set, fold];
}
