/**
 * YAML front matter: the `---` block at the top of a note. Reads what Obsidian and Annoto's export write
 * (lib/export/note.ts): `key: value`, lists as `- item` lines or `[a, b]`, quoted strings, numbers, booleans,
 * `|` / `>` text blocks. A nested map is kept as its text.
 * ponytail: a subset of YAML, not a YAML parser; add the `yaml` package if notes need anchors or nested maps.
 */

export type FrontMatterValue = string | number | boolean | null | FrontMatterValue[];

export interface FrontMatter {
  data: Record<string, FrontMatterValue>;
  body: string;
  /** Lines it could not read (kept out of `data`). */
  unread: number;
}

const OPEN = /^\uFEFF?---[ \t]*\r?\n/;
const CLOSE = /^(?:---|\.\.\.)[ \t]*$/m;
const KEY_LINE = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s#'"\-?:,[\]{}&*!|>%@`][^:]*?|-[^\s:][^:]*?)[ \t]*:(?:[ \t]+(.*))?$/;
const LIST_ITEM = /^[ \t]*-(?:[ \t]+(.*))?$/;
// No leading zero (a zip code or a phone number stays text), no `1,000`.
const NUMBER = /^[-+]?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][-+]?\d+)?$/;

/** Splits `text` into its front matter and the body after it. No block, or one never closed: all body. */
export function readFrontMatter(text: string): FrontMatter {
  const open = OPEN.exec(text);
  if (!open) return { data: {}, body: text, unread: 0 };
  const rest = text.slice(open[0].length);
  const close = CLOSE.exec(rest);
  if (!close) return { data: {}, body: text, unread: 0 };
  const block = rest.slice(0, close.index);
  const body = rest.slice(close.index + close[0].length).replace(/^\r?\n/, '');
  return { ...parseBlock(block), body };
}

function parseBlock(block: string): { data: Record<string, FrontMatterValue>; unread: number } {
  const lines = block.replace(/\r\n?/g, '\n').split('\n');
  const data: Record<string, FrontMatterValue> = {};
  let unread = 0;
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim() || line.trimStart().startsWith('#')) { i++; continue; }
    const m = /^\S/.test(line) ? KEY_LINE.exec(line) : null;
    if (!m) { unread++; i++; continue; }
    const key = scalarText(m[1]);
    const raw = stripComment(m[2] ?? '');
    i++;
    // The lines under the key: a list, a text block or a nested map.
    const under: string[] = [];
    for (; i < lines.length && (!lines[i].trim() || /^[ \t]/.test(lines[i]) || LIST_ITEM.test(lines[i])); i++) under.push(lines[i]);
    while (under.length && !under[under.length - 1].trim()) under.pop();
    data[key] = valueOf(raw, under);
  }
  return { data, unread };
}

function valueOf(raw: string, under: string[]): FrontMatterValue {
  if (/^[|>][+-]?\d*$/.test(raw)) return textBlock(raw[0] === '>', under);
  if (raw) return raw.startsWith('[') ? flowList(raw) : scalar(raw);
  if (!under.length) return null;
  if (under.every((l) => !l.trim() || LIST_ITEM.test(l))) {
    return under.filter((l) => l.trim()).map((l) => scalar(stripComment(LIST_ITEM.exec(l)![1] ?? '')));
  }
  // A nested map (or a list of maps): kept as its own text, so nothing is lost.
  return dedentAll(under).join('\n');
}

function dedentAll(lines: string[]): string[] {
  const indent = Math.min(...lines.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length));
  return lines.map((l) => l.slice(indent));
}

/** `|` keeps line breaks; `>` folds them into spaces (a blank line stays a break). */
function textBlock(folded: boolean, under: string[]): string {
  const lines = dedentAll(under.length ? under : ['']);
  if (!folded) return lines.join('\n');
  return lines.join('\n').split(/\n{2,}/).map((p) => p.replace(/\n/g, ' ')).join('\n');
}

/** `[a, "b, c", 3]` → ['a', 'b, c', 3]. */
function flowList(raw: string): FrontMatterValue {
  const inner = raw.trim();
  if (!inner.endsWith(']')) return raw;
  const items: string[] = [];
  let current = '';
  let quote: string | null = null;
  for (const c of inner.slice(1, -1)) {
    if (quote) {
      current += c;
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'") {
      quote = c;
      current += c;
    } else if (c === ',') {
      items.push(current);
      current = '';
    } else current += c;
  }
  items.push(current);
  return items.map((s) => s.trim()).filter(Boolean).map(scalar);
}

/** A ` # comment` after a bare value; a `#` inside quotes or a word stays. */
function stripComment(raw: string): string {
  const value = raw.trim();
  if (value.startsWith('"') || value.startsWith("'")) return value;
  return value.replace(/\s+#.*$/, '').trim();
}

function scalar(raw: string): FrontMatterValue {
  const value = raw.trim();
  if (value.startsWith('"') || value.startsWith("'")) return scalarText(value);
  if (value === '' || value === '~' || /^null$/i.test(value)) return null;
  if (/^true$/i.test(value)) return true;
  if (/^false$/i.test(value)) return false;
  if (NUMBER.test(value)) return Number(value);
  return value;
}

/** A quoted scalar's text (JSON escapes are YAML's double-quoted escapes); a bare one as it is. */
function scalarText(raw: string): string {
  const value = raw.trim();
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    try {
      return JSON.parse(value) as string;
    } catch {
      return value.slice(1, -1);
    }
  }
  if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) return value.slice(1, -1).replace(/''/g, "'");
  return value;
}
