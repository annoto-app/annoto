import type { PropertyKind, PropertyDef } from '../../types/domain';

export interface PropertyKindMeta {
  kind: PropertyKind;
  label: string;
}

export const PROPERTY_KINDS: PropertyKindMeta[] = [
  { kind: 'text', label: 'Text' },
  { kind: 'number', label: 'Number' },
  { kind: 'date', label: 'Date' },
  { kind: 'checkbox', label: 'Checkbox' },
  { kind: 'label', label: 'Label' },
  { kind: 'object', label: 'Object' },
];

const VALID_KINDS = new Set<string>(PROPERTY_KINDS.map((k) => k.kind));

export function parseChoices(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(',')) {
    const t = raw.trim();
    if (t && !seen.has(t)) {
      seen.add(t);
      out.push(t);
    }
  }
  return out;
}

export function serializeChoices(choices: string[] | undefined): string {
  return (choices ?? []).join(', ');
}

export function validatePropertyDef(def: PropertyDef): string | null {
  if (!def.name.trim()) return 'Property name is required';
  if (!VALID_KINDS.has(def.kind)) return `Invalid kind: ${def.kind}`;
  return null;
}
