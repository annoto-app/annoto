import type { ProseMirrorJSON } from '../../types/domain';

type PMNode = ProseMirrorJSON;

/** How sure a match names the object: 3 a capitalised title used mid-sentence ("…Enabling Plugins."), 2 the title as
 *  written, 1 in another case ("ada lovelace") or in a transcript. */
export type MentionConfidence = 1 | 2 | 3;

/** A plain-text mention of a note's title in another note, ready to show and to link. */
export interface UnlinkedMention {
  /** The mentions in the doc this row stands for (0 = first, in document order): what `linkMention` takes. More than
   *  one when the same words come back word for word (a line pasted twice): one row, one Link for all of them. */
  occurrences: number[];
  /** The words around it in its paragraph, and the mention as written. */
  before: string;
  match: string;
  after: string;
  confidence: MentionConfidence;
}

/** Words of context shown each side of a mention, in characters. */
const CONTEXT = 60;
/** Code is not prose, and a linked word already points somewhere. */
const SKIP_BLOCKS = new Set(['codeBlock']);
const SKIP_MARKS = new Set(['code', 'link']);
/** A recording's transcript: turns of "15:43 **You:** …", spoken words rather than written ones. */
const TRANSCRIPT = 'meetingRecording';

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const squash = (s: string): string => s.trim().replace(/\s+/g, ' ');

/** The title as a whole-word, case-insensitive pattern; any run of spaces matches any other. Null for a title with no word. */
export function mentionPattern(title: string): RegExp | null {
  const words = title.trim().split(/\s+/).filter(Boolean);
  if (!words.some((w) => /[\p{L}\p{N}]/u.test(w))) return null;
  return new RegExp(`(?<![\\p{L}\\p{N}_])${words.map(escape).join('\\s+')}(?![\\p{L}\\p{N}_])`, 'giu');
}

/** A one-word title ("Plugins", "Budget"): everyday text uses the word too, so only the title as written counts.
 *  ponytail: every one-word title, rare or common; a word-frequency list if a rare one misses its lower-case uses. */
export function isGenericTitle(title: string): boolean {
  return squash(title).split(' ').length === 1;
}

const inlineText = (n: PMNode): string => (n.type === 'text' ? n.text ?? '' : n.type === 'wikilink' ? String(n.attrs?.alias || n.attrs?.label || '') : '');
const isTextblock = (n: PMNode): boolean => (n.content ?? []).some((c) => c.type === 'text' || c.type === 'wikilink');
/** A transcript turn's speaker ("You:", "Maya Chen:"), bold at the start of the turn. */
const isSpeakerLabel = (n: PMNode): boolean => n.marks?.some((m) => m.type === 'bold') === true && /:\s*$/.test(n.text ?? '');
const linkable = (n: PMNode, inTranscript: boolean): boolean =>
  n.type === 'text' && !n.marks?.some((m) => SKIP_MARKS.has(m.type)) && !(inTranscript && isSpeakerLabel(n));

/** The run of non-space characters holding text[from, to) looks like an address: a URL, a path or an email. */
function insideAddress(text: string, from: number, to: number): boolean {
  const start = text.slice(0, from).search(/\S*$/);
  const rest = text.slice(to).search(/\s/);
  const token = text.slice(start, rest < 0 ? text.length : to + rest);
  return /:\/\/|^www\.|@/i.test(token) || (token.match(/\//g) ?? []).length >= 2;
}

/** Nothing before it in its paragraph but the end of a sentence, a list marker or a speaker's label. */
const atSentenceStart = (lead: string): boolean => /(^|[.!?…:;]["'”’)\]]*)\s*$/u.test(lead) || /^\s*[-*•]\s*$/.test(lead);

/** How sure this match names the object (see MentionConfidence); null when it does not count at all. */
function confidenceOf(title: string, match: string, lead: string, inTranscript: boolean): MentionConfidence | null {
  const asWritten = squash(match) === squash(title);
  if (!asWritten) return isGenericTitle(title) ? null : 1;
  const deliberate = /^\p{Lu}/u.test(title) && !atSentenceStart(lead);
  const score = (deliberate ? 3 : 2) - (inTranscript ? 1 : 0);
  return score as MentionConfidence;
}

interface Hit {
  /** The inline content of the paragraph-like node holding it, the child holding it, and where in that child. */
  block: PMNode[];
  child: number;
  start: number;
  end: number;
  /** The paragraph's text and the mention's place in it. */
  text: string;
  from: number;
  to: number;
  confidence: MentionConfidence;
}

/**
 * Visits every mention that counts, in document order: not in code, a link, a speaker label or an address, and for a
 * one-word title only as written. A mention split by formatting ("**Ada** Lovelace") spans two text nodes and is not
 * found. ponytail: match per text node; join runs if that matters.
 */
function eachMention(doc: PMNode, title: string, onHit: (hit: Hit) => void): void {
  const re = mentionPattern(title);
  if (!re) return;
  const walk = (node: PMNode, inTranscript: boolean): void => {
    if (SKIP_BLOCKS.has(node.type)) return;
    const content = node.content ?? [];
    const transcript = inTranscript || node.type === TRANSCRIPT;
    if (!isTextblock(node)) { content.forEach((c) => walk(c, transcript)); return; }
    const text = content.map(inlineText).join('');
    let offset = 0;
    content.forEach((child, i) => {
      const at = offset;
      offset += inlineText(child).length;
      if (!linkable(child, transcript)) return;
      for (const m of (child.text ?? '').matchAll(re)) {
        const from = at + m.index;
        const to = from + m[0].length;
        if (insideAddress(text, from, to)) continue;
        const confidence = confidenceOf(title, m[0], text.slice(0, from), transcript);
        if (confidence === null) continue;
        onHit({ block: content, child: i, start: m.index, end: m.index + m[0].length, text, from, to, confidence });
      }
    });
  };
  walk(doc, false);
}

/** Plain-text mentions of `title` in `doc` that count (see eachMention); the same words twice make one row. */
export function findMentions(doc: PMNode, title: string): UnlinkedMention[] {
  const rows = new Map<string, UnlinkedMention>();
  let n = 0;
  eachMention(doc, title, ({ text, from, to, confidence }) => {
    // Cut context at a word, with an ellipsis where the paragraph goes on.
    const cutStart = from > CONTEXT;
    const cutEnd = to + CONTEXT < text.length;
    const before = text.slice(Math.max(0, from - CONTEXT), from);
    const after = text.slice(to, to + CONTEXT);
    const mention = {
      before: cutStart ? `…${before.replace(/^\S*\s+/, '')}` : before.trimStart(),
      match: text.slice(from, to),
      after: cutEnd ? `${after.replace(/\s+\S*$/, '')}…` : after.trimEnd(),
    };
    const key = `${mention.before}\u0000${mention.match}\u0000${mention.after}`;
    const seen = rows.get(key);
    const occurrence = n++;
    rows.set(key, seen
      ? { ...seen, occurrences: [...seen.occurrences, occurrence], confidence: Math.max(seen.confidence, confidence) as MentionConfidence }
      : { occurrences: [occurrence], ...mention, confidence });
  });
  return [...rows.values()];
}

/** The words a mention row is ignored by: the same whatever its place in the note. */
export const mentionKey = (m: Pick<UnlinkedMention, 'before' | 'match' | 'after'>): string => squash(`${m.before}${m.match}${m.after}`);

/**
 * `doc` with its `occurrence`-th mention of `title` turned into a link to `target` (a new doc; `doc` is
 * left as is). Null when there is no such mention any more.
 */
export function linkMention(doc: PMNode, title: string, occurrence: number, target: { id: string; label: string }): PMNode | null {
  const hits: Hit[] = [];
  eachMention(doc, title, (hit) => { hits.push(hit); });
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

/** `doc` with these mentions linked, in one go (a new doc). Null when none of them is there any more. */
export function linkMentions(doc: PMNode, title: string, occurrences: number[], target: { id: string; label: string }): PMNode | null {
  // The last first: linking a mention leaves the ones before it where they were.
  const next = [...new Set(occurrences)].sort((a, b) => b - a).reduce((d, i) => linkMention(d, title, i, target) ?? d, doc);
  return next === doc ? null : next;
}
