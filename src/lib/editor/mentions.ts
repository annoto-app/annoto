import type { ProseMirrorJSON } from '../../types/domain';

type PMNode = ProseMirrorJSON;

/** A plain-text mention of a note's title in another note, ready to show and to link. */
export interface UnlinkedMention {
  /** Which mention in the doc this is (0 = first, in document order): what `linkMention` takes. */
  occurrence: number;
  /** The words around it in its paragraph, and the mention as written. */
  before: string;
  match: string;
  after: string;
}

/** Words of context shown each side of a mention, in characters. */
const CONTEXT = 60;
/** Code is not prose, and a linked word already points somewhere. */
const SKIP_BLOCKS = new Set(['codeBlock']);
const SKIP_MARKS = new Set(['code', 'link']);

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The title as a whole-word, case-insensitive pattern; any run of spaces matches any other. Null for a title with no word. */
export function mentionPattern(title: string): RegExp | null {
  const words = title.trim().split(/\s+/).filter(Boolean);
  if (!words.some((w) => /[\p{L}\p{N}]/u.test(w))) return null;
  return new RegExp(`(?<![\\p{L}\\p{N}_])${words.map(escape).join('\\s+')}(?![\\p{L}\\p{N}_])`, 'giu');
}

const inlineText = (n: PMNode): string => (n.type === 'text' ? n.text ?? '' : n.type === 'wikilink' ? String(n.attrs?.alias || n.attrs?.label || '') : '');
const linkable = (n: PMNode): boolean => n.type === 'text' && !n.marks?.some((m) => SKIP_MARKS.has(m.type));
const isTextblock = (n: PMNode): boolean => (n.content ?? []).some((c) => c.type === 'text' || c.type === 'wikilink');

/**
 * Visits every mention in document order. `onBlock` sees each paragraph-like node's inline content and,
 * for each mention, the child holding it and where. A mention split by formatting ("**Ada** Lovelace")
 * spans two text nodes and is not found. ponytail: match per text node; join runs if that matters.
 */
function eachMention(doc: PMNode, re: RegExp, onMatch: (block: PMNode[], child: number, start: number, end: number) => void): void {
  const walk = (node: PMNode): void => {
    if (SKIP_BLOCKS.has(node.type)) return;
    const content = node.content ?? [];
    if (!isTextblock(node)) { content.forEach(walk); return; }
    content.forEach((child, i) => {
      if (!linkable(child)) return;
      for (const m of (child.text ?? '').matchAll(re)) onMatch(content, i, m.index, m.index + m[0].length);
    });
  };
  walk(doc);
}

/** Plain-text mentions of `title` in `doc`: not in code, not inside a link. */
export function findMentions(doc: PMNode, title: string): UnlinkedMention[] {
  const re = mentionPattern(title);
  if (!re) return [];
  const out: UnlinkedMention[] = [];
  eachMention(doc, re, (block, child, start, end) => {
    const offset = block.slice(0, child).reduce((n, c) => n + inlineText(c).length, 0);
    const text = block.map(inlineText).join('');
    const from = offset + start;
    const to = offset + end;
    // Cut context at a word, with an ellipsis where the paragraph goes on.
    const cutStart = from > CONTEXT;
    const cutEnd = to + CONTEXT < text.length;
    const before = text.slice(Math.max(0, from - CONTEXT), from);
    const after = text.slice(to, to + CONTEXT);
    out.push({
      occurrence: out.length,
      before: cutStart ? `…${before.replace(/^\S*\s+/, '')}` : before.trimStart(),
      match: text.slice(from, to),
      after: cutEnd ? `${after.replace(/\s+\S*$/, '')}…` : after.trimEnd(),
    });
  });
  return out;
}

/**
 * `doc` with its `occurrence`-th mention of `title` turned into a link to `target` (a new doc; `doc` is
 * left as is). Null when there is no such mention any more.
 */
export function linkMention(doc: PMNode, title: string, occurrence: number, target: { id: string; label: string }): PMNode | null {
  const re = mentionPattern(title);
  if (!re) return null;
  const hits: { block: PMNode[]; child: number; start: number; end: number }[] = [];
  eachMention(doc, re, (block, child, start, end) => { hits.push({ block, child, start, end }); });
  const hit = hits[occurrence];
  if (!hit) return null;
  const { block, child, start, end } = hit;
  const node = block[child];
  const text = node.text ?? '';
  const piece = (t: string): PMNode[] => (t ? [{ ...node, text: t }] : []);
  const replaced = [
    ...block.slice(0, child),
    ...piece(text.slice(0, start)),
    { type: 'wikilink', attrs: { targetId: target.id, label: target.label } },
    ...piece(text.slice(end)),
    ...block.slice(child + 1),
  ];
  const rebuild = (n: PMNode): PMNode =>
    n.content === block ? { ...n, content: replaced } : n.content ? { ...n, content: n.content.map(rebuild) } : n;
  return rebuild(doc);
}
