export interface SortLevel { prop: string; dir: 'asc' | 'desc' }

/** A click on a column's title: sorts by it, then the other way round, then back to `rest` (no sort by default). */
export function nextSort(sort: readonly SortLevel[], prop: string, rest: SortLevel[] = []): SortLevel[] {
  const current = sort.length === 1 && sort[0].prop === prop ? sort[0].dir : null;
  const isRest = rest.length === 1 && rest[0].prop === prop && rest[0].dir === current;
  if (current === null) return [{ prop, dir: 'asc' }];
  if (current === 'asc' || isRest) return [{ prop, dir: current === 'asc' ? 'desc' : 'asc' }];
  return rest;
}
