import type { PropertyDef } from '../../types/domain';

export interface RelationEdge {
  sourcePropertyId: string;
  targetId: string;
}

export function extractRelations(
  defs: PropertyDef[],
  properties: Record<string, unknown> | null,
): RelationEdge[] {
  if (!properties) return [];
  const edges: RelationEdge[] = [];
  const seen = new Set<string>();
  for (const def of defs) {
    if (def.kind !== 'object') continue;
    const value = properties[def.id];
    if (!Array.isArray(value)) continue;
    for (const targetId of value) {
      if (typeof targetId !== 'string') continue;
      const key = `${def.id} ${targetId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push({ sourcePropertyId: def.id, targetId });
    }
  }
  return edges;
}
