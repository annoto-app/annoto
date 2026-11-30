import type { ObjectType, PropertyDef } from '../../types/domain';

/**
 * Union of property defs across target types, deduped by (name, kind) —
 * first occurrence wins. LIMIT (accepted v1): cells read values by the FIRST
 * type's def id, so same-named defs on other types (different ids) render empty.
 */
export function unionDefs(typeIds: string[], objectTypes: ObjectType[]): PropertyDef[] {
  const seen = new Set<string>();
  const out: PropertyDef[] = [];
  for (const tid of typeIds) {
    for (const d of objectTypes.find((t) => t.id === tid)?.properties ?? []) {
      const key = `${d.name.toLowerCase()} ${d.kind}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.push(d);
      }
    }
  }
  return out;
}
