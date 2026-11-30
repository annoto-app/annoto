import type { PropertyDef } from '../../types/domain';
import { coerceValue } from '../types/propertyValues';
import { nextTaskState } from './types';
import type { TaskState } from './types';

/**
 * Status-label task source (issue #71): the historically seeded Task type tracks
 * state with a label property (Status: Todo/Doing/Done), not a checkbox. A label
 * def counts as a status source when its choices include, case-insensitively,
 * 'done' AND 'todo'/'open' — that keeps ordinary category labels (e.g. a Project
 * "Type": Work/Personal) from turning their objects into tasks.
 */
export function findStatusLabelDef(defs: PropertyDef[]): PropertyDef | null {
  return (
    defs.find((d) => {
      if (d.kind !== 'label') return false;
      const lc = (d.choices ?? []).map((c) => c.toLowerCase());
      return lc.includes('done') && (lc.includes('todo') || lc.includes('open'));
    }) ?? null
  );
}

/** Map a stored label value to a TaskState. Unset counts as open: the type
 *  itself is task-shaped, so every object of it is a task. */
export function taskStateFromLabel(raw: unknown): TaskState {
  const lc = typeof raw === 'string' ? raw.toLowerCase() : '';
  if (lc === 'done') return 'done';
  if (lc === 'doing') return 'doing';
  return 'open';
}

/** The def's own choice string for a state (preserves the type's casing), or
 *  null when the def has no matching choice. */
export function labelChoiceForState(def: PropertyDef, state: TaskState): string | null {
  const match = (want: string[]) =>
    (def.choices ?? []).find((c) => want.includes(c.toLowerCase())) ?? null;
  if (state === 'done') return match(['done']);
  if (state === 'doing') return match(['doing']);
  return match(['todo', 'open']);
}

/** The choice string a cycle click writes next — skips 'doing' when the def
 *  lacks that choice (open → done directly). Null when the def can't express
 *  the next state at all. */
export function nextLabelChoice(def: PropertyDef, current: TaskState): string | null {
  let next = nextTaskState(current);
  if (next === 'doing' && labelChoiceForState(def, 'doing') === null) next = 'done';
  return labelChoiceForState(def, next);
}

/** The winning task-state def of a type and which rule it won by. */
export type TaskDefResolution =
  | { kind: 'checkbox'; def: PropertyDef }
  | { kind: 'status'; def: PropertyDef };

/**
 * The ONE task-shape rule (spec 2026-07-04 §3): the first checkbox def wins,
 * else the status-label def, else null (the type is not task-shaped). Shared
 * by objectTaskState and the page/embed checkbox surfaces (issue #81) — how
 * an UNSET value maps to a state stays a per-surface policy.
 */
export function resolveTaskDef(defs: PropertyDef[]): TaskDefResolution | null {
  const checkboxDef = defs.find((d) => d.kind === 'checkbox');
  if (checkboxDef) return { kind: 'checkbox', def: checkboxDef };
  const statusDef = findStatusLabelDef(defs);
  return statusDef ? { kind: 'status', def: statusDef } : null;
}

/**
 * TaskState of an object given its type's property defs — resolveTaskDef plus
 * the collection-surface unset policy: unset checkbox = not a task (#35),
 * unset status label = open (the type itself is task-shaped).
 */
export function objectTaskState(
  properties: Record<string, unknown> | null | undefined,
  defs: PropertyDef[],
): TaskState | null {
  const resolved = resolveTaskDef(defs);
  if (!resolved) return null;
  const raw = properties ? properties[resolved.def.id] : undefined;
  if (resolved.kind === 'checkbox') return coerceValue('checkbox', raw) as TaskState | null;
  return taskStateFromLabel(raw);
}
