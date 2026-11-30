import type { FilterTree, Group, Rule } from './types';
import { isGroup } from './treeOps';

/** Sentinel rule values bound to the object a contextual collection runs on. */
export const SELF = '$self';
export const SELF_TITLE = '$self.title';

export const isSelfValue = (v: unknown): boolean => v === SELF || v === SELF_TITLE;

/**
 * Replace `$self` / `$self.title` rule values with the current object's id / title,
 * at any depth. Non-sentinel rules are unchanged. No current object → '' (so the
 * rule matches nothing). Pure — returns a new tree.
 */
export function resolveSelfTree(
  tree: FilterTree,
  current: { id: string; title: string } | null,
): FilterTree {
  const resolveRule = (r: Rule): Rule =>
    r.value === SELF ? { ...r, value: current?.id ?? '' }
      : r.value === SELF_TITLE ? { ...r, value: current?.title ?? '' }
        : r;
  const walk = (g: Group): Group => ({
    ...g,
    rules: g.rules.map((n) => (isGroup(n) ? walk(n) : resolveRule(n))),
  });
  return walk(tree);
}
