import type { PropertyKind } from '../../types/domain';

/** The checkbox kind stores a TaskState string ('open'|'doing'|'done') — covered
 *  by the `string` member. Other kinds use string | number | boolean | string[] | null. */
export type PropertyValue = string | number | boolean | string[] | null;

export function coerceValue(kind: PropertyKind, raw: unknown): PropertyValue {
  if (kind === 'object') {
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [];
  }
  if (kind === 'checkbox') {
    // Checkbox properties store a TaskState string ('open'|'doing'|'done').
    // Three distinguishable states (#35):
    //   - SET checked       → 'done'        (incl. legacy boolean true)
    //   - SET unchecked      → 'open'        (incl. legacy boolean false)
    //   - UNSET / never set  → null          (distinct from explicit unchecked)
    // Unset/invalid must NOT silently collapse to 'open', so a stored `false`
    // (explicitly unchecked) stays distinguishable from a missing value.
    if (raw === true) return 'done';
    if (raw === false) return 'open';
    if (raw === 'doing' || raw === 'done' || raw === 'open') return raw;
    return null;
  }
  if (kind === 'number') {
    if (raw === '' || raw === null || raw === undefined) return null;
    const n = typeof raw === 'number' ? raw : Number(raw);
    return Number.isFinite(n) ? n : null;
  }
  return raw === null || raw === undefined ? '' : String(raw);
}

export function getValue(properties: Record<string, unknown> | null, defId: string): PropertyValue | undefined {
  if (!properties) return undefined;
  return properties[defId] as PropertyValue | undefined;
}

export function setValueInMap(
  properties: Record<string, unknown> | null,
  defId: string,
  value: PropertyValue,
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...(properties ?? {}) };
  const isEmptyArray = Array.isArray(value) && value.length === 0;
  if (value === null || value === '' || isEmptyArray) {
    delete next[defId];
  } else {
    next[defId] = value;
  }
  return next;
}
