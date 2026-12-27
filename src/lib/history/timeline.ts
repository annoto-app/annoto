// The version history's timeline (components/history): how much changed at each step, and which version to read next.
import { diffLines, type DocLine } from './versionDiff';

/** Words added and removed from one version to the next. */
export interface Change { added: number; removed: number }

const words = (text: string): number => text.split(/\s+/).filter(Boolean).length;

export function changeSize(before: readonly DocLine[], after: readonly DocLine[]): Change {
  return diffLines(before, after).reduce<Change>((sum, row) => {
    if (row.op === 'same') return sum;
    if (row.op !== 'changed') return { ...sum, [row.op]: sum[row.op] + words(row.line.text) };
    return row.parts.reduce((s, p) => (p.op === 'same' ? s : { ...s, [p.op]: s[p.op] + words(p.text) }), sum);
  }, { added: 0, removed: 0 });
}

const wordsOf = (n: number): string => (n === 1 ? '1 word' : `${n} words`);

/** As a sentence reads it: '5 words added, 2 removed'. */
export function changeText({ added, removed }: Change): string {
  if (added && removed) return `${wordsOf(added)} added, ${removed} removed`;
  if (added) return `${wordsOf(added)} added`;
  return removed ? `${wordsOf(removed)} removed` : 'no text changed';
}

/** As a line of facts shows it: '+5 −2 words'. */
export function changeShort({ added, removed }: Change): string {
  const total = added || removed;
  if (!total) return 'No text changed';
  const parts = [added ? `+${added}` : '', removed ? `−${removed}` : ''].filter(Boolean).join(' ');
  return `${parts} ${added + removed === 1 ? 'word' : 'words'}`;
}

const NOTCH_NONE_PX = 4;
const NOTCH_MIN_PX = 8;
const NOTCH_MAX_PX = 32;
const NOTCH_PX_PER_ROOT_WORD = 4;

/** A notch's height. Absolute, not against the biggest change, so no notch moves as more versions are measured; the
 *  square root keeps one word and a hundred both readable. */
export function notchHeight({ added, removed }: Change): number {
  const n = added + removed;
  return n ? Math.min(NOTCH_MAX_PX, NOTCH_MIN_PX + Math.round(NOTCH_PX_PER_ROOT_WORD * Math.sqrt(n))) : NOTCH_NONE_PX;
}

/** The step (0 to `last`) nearest to `fraction` of the way along. */
export const notchAt = (fraction: number, last: number): number => Math.round(Math.min(Math.max(fraction, 0), 1) * last);

/** The indexes of a list of `count`, from `at` outwards (the older side first), at most `limit` of them. */
export function nearestFirst(count: number, at: number, limit: number): number[] {
  const out: number[] = [];
  for (let d = 0; d < count && out.length < limit; d++) {
    for (const i of d === 0 ? [at] : [at - d, at + d]) if (i >= 0 && i < count && out.length < limit) out.push(i);
  }
  return out;
}
