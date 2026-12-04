import type { AnnotoObject, ObjectType, PropertyDef, ProseMirrorJSON } from '../../types/domain';
import { docToMarkdown, type MarkdownContext } from './markdown';

export type YamlValue = string | number | boolean | string[];

export interface NoteInput {
  object: AnnotoObject;
  type: ObjectType | undefined;
  tags: string[];
  doc: ProseMirrorJSON;
}

/** Keys Annoto writes itself: a property with one of these names gets a number (`tags 2`). */
const OWN_KEYS = ['title', 'type', 'tags', 'created', 'updated', 'annoto-id', 'inbox'];

/** One `.md` file: YAML front matter (title, type, tags, dates, id, properties), then the body. */
export function noteMarkdown({ object, type, tags, doc }: NoteInput, ctx: MarkdownContext): string {
  const entries: [string, YamlValue][] = [
    ['title', object.title],
    ...(type ? [['type', type.name] as [string, YamlValue]] : []),
    ['tags', tags],
    ['created', object.createdAt],
    ['updated', object.updatedAt],
    // Lets a later import recognize the note instead of making a copy.
    ['annoto-id', object.id],
    ...(object.inbox ? [['inbox', true] as [string, YamlValue]] : []),
    ...propertyEntries(type?.properties ?? [], object.properties ?? {}, ctx),
  ];
  const body = docToMarkdown(doc, ctx);
  return body ? `${frontMatter(entries)}\n\n${body}\n` : `${frontMatter(entries)}\n`;
}

function propertyEntries(defs: PropertyDef[], values: Record<string, unknown>, ctx: MarkdownContext): [string, YamlValue][] {
  const taken = new Set(OWN_KEYS);
  return defs.flatMap((def): [string, YamlValue][] => {
    const value = propertyValue(def, values[def.id], ctx);
    if (value === null) return [];
    let key = def.name.trim() || 'Property';
    for (let n = 2; taken.has(key.toLowerCase()); n++) key = `${def.name.trim() || 'Property'} ${n}`;
    taken.add(key.toLowerCase());
    return [[key, value]];
  });
}

function propertyValue(def: PropertyDef, raw: unknown, ctx: MarkdownContext): YamlValue | null {
  switch (def.kind) {
    case 'number': return typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
    // Obsidian's checkbox is a boolean; "doing" has no boolean, so it stays a word.
    case 'checkbox': return raw === 'done' || raw === true ? true : raw === 'open' || raw === false ? false : raw === 'doing' ? 'doing' : null;
    // Obsidian's link properties: quoted wikilinks.
    case 'object': {
      const ids = Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [];
      return ids.length ? ids.map((id) => `[[${ctx.link(id, '')}]]`) : null;
    }
    default: return typeof raw === 'string' && raw.trim() ? raw : null;
  }
}

/** `---` fences around `key: value` lines; lists as `- item` lines, empty lists left out. */
export function frontMatter(entries: [string, YamlValue][]): string {
  const lines = entries.flatMap(([key, value]) => {
    if (Array.isArray(value)) return value.length ? [`${yamlScalar(key)}:`, ...value.map((v) => `  - ${yamlScalar(v)}`)] : [];
    return [`${yamlScalar(key)}: ${yamlScalar(value)}`];
  });
  return ['---', ...lines, '---'].join('\n');
}

const RESERVED_WORDS = /^(true|false|yes|no|on|off|y|n|null|~)$/i;
const NUMBER_LIKE = /^([-+]?[\d_]+(\.[\d_]*)?([eE][-+]?\d+)?|[-+]?\.(inf|nan)|0[xo][\da-f_]+)$/i;
// Starts with a YAML indicator or a space, holds `: ` / ` #`, a flow character, a quote or a line break.
const NEEDS_QUOTES = /^[\s\-?:,[\]{}#&*!|>'"%@`]|:\s|:$|\s#|[[\]{},"\n\r\t]|\s$/;

/** A YAML scalar: bare when it reads back as the same string, else double-quoted (JSON escapes are valid YAML). */
export function yamlScalar(value: string | number | boolean): string {
  if (typeof value !== 'string') return String(value);
  if (value === '' || RESERVED_WORDS.test(value) || NUMBER_LIKE.test(value) || NEEDS_QUOTES.test(value)) return JSON.stringify(value);
  return value;
}
