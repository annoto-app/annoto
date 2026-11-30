import type { PropertyDef } from '../../types/domain';
import { setValueInMap, type PropertyValue } from './propertyValues';

export type ConversionMapping = Record<string, string | null>;

function hasValue(properties: Record<string, unknown> | null, defId: string): boolean {
  if (!properties) return false;
  const v = properties[defId];
  if (v === undefined || v === null || v === '') return false;
  if (Array.isArray(v) && v.length === 0) return false;
  return true;
}

export function compatibleSources(newProp: PropertyDef, fromProps: PropertyDef[]): PropertyDef[] {
  return fromProps.filter((p) => p.kind === newProp.kind);
}

export function computeDefaultMapping(
  fromProps: PropertyDef[],
  toProps: PropertyDef[],
  properties: Record<string, unknown> | null,
): ConversionMapping {
  const mapping: ConversionMapping = {};
  for (const newProp of toProps) {
    const match = fromProps.find(
      (p) =>
        p.kind === newProp.kind &&
        p.name.trim().toLowerCase() === newProp.name.trim().toLowerCase() &&
        hasValue(properties, p.id),
    );
    mapping[newProp.id] = match ? match.id : null;
  }
  return mapping;
}

export function droppedSources(
  mapping: ConversionMapping,
  fromProps: PropertyDef[],
  properties: Record<string, unknown> | null,
): PropertyDef[] {
  const used = new Set(Object.values(mapping).filter((v): v is string => v !== null));
  return fromProps.filter((p) => hasValue(properties, p.id) && !used.has(p.id));
}

export function applyConversion(
  mapping: ConversionMapping,
  fromProps: PropertyDef[],
  toProps: PropertyDef[],
  properties: Record<string, unknown> | null,
): Record<string, unknown> {
  let next: Record<string, unknown> = {};
  for (const newProp of toProps) {
    const oldId = mapping[newProp.id];
    if (!oldId) continue;
    const oldProp = fromProps.find((p) => p.id === oldId);
    if (!oldProp || oldProp.kind !== newProp.kind) continue;
    const value = (properties?.[oldId] ?? null) as PropertyValue;
    next = setValueInMap(next, newProp.id, value);
  }
  return next;
}
