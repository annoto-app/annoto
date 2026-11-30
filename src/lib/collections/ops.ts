import type { Op, PropMeta } from './types';

const UNIVERSAL: { op: Op; label: string }[] = [
  { op: 'empty', label: 'is empty' },
  { op: 'nempty', label: 'is not empty' },
];

export function opsForKind(kind: PropMeta['kind']): { op: Op; label: string }[] {
  switch (kind) {
    case 'label':
    case 'relation':
      return [
        { op: 'is', label: 'is' }, { op: 'is_not', label: 'is not' },
        { op: 'any', label: 'is any of' }, { op: 'none', label: 'is none of' },
        ...UNIVERSAL,
      ];
    case 'tags':
    case 'object':
      return [
        { op: 'has', label: 'contains' }, { op: 'nhas', label: "doesn't contain" },
        ...UNIVERSAL,
      ];
    case 'number':
      return [
        { op: 'eq', label: '=' }, { op: 'gt', label: '>' }, { op: 'lt', label: '<' },
        { op: 'between', label: 'between' }, ...UNIVERSAL,
      ];
    case 'date':
      return [
        { op: 'dateEq', label: 'on' }, { op: 'before', label: 'before' }, { op: 'after', label: 'after' },
        { op: 'overdue', label: 'is overdue' }, { op: 'today', label: 'is today' },
        { op: 'week', label: 'is this week' }, { op: 'next7', label: 'within 7 days' },
        ...UNIVERSAL,
      ];
    case 'checkbox':
      return [
        { op: 'checked', label: 'is done' }, { op: 'unchecked', label: 'is not done' },
        { op: 'stateIs', label: 'state is' },
      ];
    case 'text':
      return [
        { op: 'contains', label: 'contains' }, { op: 'is_text', label: 'is' },
        { op: 'starts', label: 'starts with' }, { op: 'empty', label: 'is empty' },
      ];
    default:
      return [];
  }
}

const VALUELESS: Op[] = ['empty', 'nempty', 'overdue', 'today', 'week', 'next7', 'checked', 'unchecked'];
export function opNeedsValue(op: Op): boolean {
  return !VALUELESS.includes(op);
}

const LABELS: Record<Op, string> = {
  is: 'is', is_not: 'is not', any: 'is any of', none: 'is none of',
  has: 'contains', nhas: "doesn't contain",
  eq: '=', gt: '>', lt: '<', between: 'between',
  dateEq: 'on', before: 'before', after: 'after',
  overdue: 'is overdue', today: 'is today', week: 'is this week', next7: 'within 7 days',
  checked: 'is done', unchecked: 'is not done', stateIs: 'state is',
  contains: 'contains', is_text: 'is', starts: 'starts with',
  empty: 'is empty', nempty: 'is not empty',
};
export function opLabel(op: Op): string {
  return LABELS[op] ?? op;
}
