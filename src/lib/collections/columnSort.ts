export interface SortLevel { prop: string; dir: 'asc' | 'desc' }

/** A click on a column's title: sorts by it, then the other way round, then back to no sort. */
export function nextSort(sort: readonly SortLevel[], prop: string): SortLevel[] {
  const current = sort.length === 1 && sort[0].prop === prop ? sort[0].dir : null;
  if (current === null) return [{ prop, dir: 'asc' }];
  return current === 'asc' ? [{ prop, dir: 'desc' }] : [];
}
