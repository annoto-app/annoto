import type { PropertyDef, PropertyKind } from '../../types/domain';
import type { PropertyValue } from '../types/propertyValues';
import type { FrontMatterValue } from './frontMatter';

/**
 * Front matter keys the import reads itself; every other key becomes a property. Aliases find links, then go:
 * Annoto has none. `cssclasses` only styles a note in Obsidian.
 */
export const OWN_KEYS = new Set(['title', 'type', 'tags', 'tag', 'created', 'updated', 'annoto-id', 'inbox', 'aliases', 'alias', 'cssclasses', 'cssclass']);

/** The keys of `data` that become properties: not the import's own, not empty. */
export function propertyEntries(data: Record<string, FrontMatterValue>): [string, FrontMatterValue][] {
  return Object.entries(data).filter(([key, v]) => key.trim() && !OWN_KEYS.has(key.trim().toLowerCase()) && present(v));
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A label needs few values, each short, each used more than once on average: Status, Stage, Priority. */
const MAX_LABEL_CHOICES = 12;
const MAX_LABEL_LENGTH = 40;
/** `[[Name]]` or `[[Name|Alias]]`, the way Obsidian and Annoto's export write a link property. */
const LINK = /^\[\[([^\]|#^]+)(?:[#^][^\]|]*)?(?:\|[^\]]*)?\]\]$/;

const present = (v: FrontMatterValue): boolean => v !== null && v !== '' && !(Array.isArray(v) && v.length === 0);
const isLink = (v: FrontMatterValue): boolean => typeof v === 'string' && LINK.test(v.trim());

/** The name a `[[Name|Alias]]` value points to, or null for a value that is not a link. */
export function linkName(v: FrontMatterValue): string | null {
  return typeof v === 'string' ? (LINK.exec(v.trim())?.[1].trim() ?? null) : null;
}

/** The kind a new property gets from every value the imported notes give it. Mixed values: text. */
export function inferKind(values: FrontMatterValue[]): Pick<PropertyDef, 'kind' | 'choices'> {
  const set = values.filter(present);
  if (!set.length) return { kind: 'text' };
  // Annoto's export writes a doing checkbox as the word.
  if (set.every((v) => typeof v === 'boolean' || v === 'doing') && set.some((v) => typeof v === 'boolean')) return { kind: 'checkbox' };
  if (set.every((v) => typeof v === 'number')) return { kind: 'number' };
  if (set.every((v) => typeof v === 'string' && DAY.test(v))) return { kind: 'date' };
  if (set.every((v) => isLink(v) || (Array.isArray(v) && v.every(isLink)))) return { kind: 'object' };
  if (set.every((v) => typeof v === 'string' && v.length <= MAX_LABEL_LENGTH && !v.includes('\n'))) {
    const choices = [...new Set(set as string[])];
    if (choices.length <= MAX_LABEL_CHOICES && set.length >= 2 * choices.length) return { kind: 'label', choices };
  }
  return { kind: 'text' };
}

export const asText = (v: FrontMatterValue): string => (Array.isArray(v) ? v.filter(present).map(asText).join(', ') : String(v ?? ''));

/**
 * `v` as a value of `def`, or undefined when it does not fit (a word in a number property). Object properties keep
 * the targets `resolve` finds; it returns null for a name that is nowhere.
 */
export function convertValue(def: Pick<PropertyDef, 'kind'>, v: FrontMatterValue, resolve: (name: string) => string | null): PropertyValue | undefined {
  if (!present(v)) return null;
  switch (def.kind as PropertyKind) {
    case 'number': {
      const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
      return Number.isFinite(n) ? n : undefined;
    }
    case 'date': {
      // A date and time keeps its day: the property holds days.
      const s = typeof v === 'string' ? v.trim() : '';
      return DAY.test(s) || /^\d{4}-\d{2}-\d{2}T/.test(s) ? s.slice(0, 10) : undefined;
    }
    case 'checkbox':
      if (v === true || v === 'done') return 'done';
      if (v === false || v === 'open') return 'open';
      return v === 'doing' ? 'doing' : undefined;
    case 'label':
      return Array.isArray(v) ? (v.length === 1 && !Array.isArray(v[0]) ? String(v[0]) : undefined) : String(v);
    case 'object': {
      const names = (Array.isArray(v) ? v : [v]).map((x) => linkName(x) ?? (typeof x === 'string' ? x.trim() : '')).filter(Boolean);
      return names.map(resolve).filter((id): id is string => id !== null);
    }
    default:
      return asText(v);
  }
}
