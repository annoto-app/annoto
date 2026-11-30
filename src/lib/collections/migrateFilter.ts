import type { PropertyOp, Query, QueryFilter } from '../../types/domain';
import { withIds } from './treeOps';
import type { FilterTree, Group, Op, Rule } from './types';

const OP_MAP: Record<PropertyOp, Op> = {
  contains: 'contains', equals: 'is_text',
  eq: 'eq', lt: 'lt', gt: 'gt',
  dateEq: 'dateEq', before: 'before', after: 'after',
  isChecked: 'checked', isUnchecked: 'unchecked',
  labelEquals: 'is', includes: 'has',
};

export function mapOp(op: PropertyOp): Op {
  return OP_MAP[op];
}

function toRule(f: QueryFilter, tagName: (id: string) => string): Rule | null {
  if (f.kind === 'property') {
    return { id: '', prop: f.propId, cmp: mapOp(f.op), value: f.value };
  }
  if (f.kind === 'tag') {
    return { id: '', prop: 'tags', cmp: 'has', value: tagName(f.tagId) };
  }
  return null; // collection + inbox dropped
}

export function queryToFilterTree(query: Query, tagName: (id: string) => string): FilterTree {
  const rules = query.filters
    .map((f) => toRule(f, tagName))
    .filter((r): r is Rule => r !== null);
  const group: Group = { id: '', op: query.matchMode === 'any' ? 'or' : 'and', rules };
  return withIds(group);
}
