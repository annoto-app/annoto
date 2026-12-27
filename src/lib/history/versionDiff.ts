// The version history's preview (components/history): a note as readable lines, and what changed between two of its
// versions, line by line and, inside a line that changed, word by word.
import { diffComm } from 'node-diff3';
import type { ProseMirrorJSON } from '../../types/domain';
import { shortDate } from '../date/day';

type Node = ProseMirrorJSON;

export type LineKind = 'paragraph' | 'heading' | 'bullet' | 'number' | 'task' | 'quote' | 'code' | 'rule' | 'media';

export interface DocLine {
  kind: LineKind;
  text: string;
  /** How deep in lists. */
  depth: number;
  /** A heading's level; a numbered item's number. */
  level?: number;
  /** A to-do that is done. */
  done?: boolean;
}

export interface DiffPart { op: 'same' | 'added' | 'removed'; text: string }

/** One line of the comparison. 'changed': the line is in both, edited; `parts` say how. */
export type DiffRow =
  | { op: 'same' | 'added' | 'removed'; line: DocLine }
  | { op: 'changed'; line: DocLine; parts: DiffPart[] };

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** The words of inline content: text, a link's label, a date pill's date. */
function inlineText(nodes: readonly Node[]): string {
  return nodes.map((n) => {
    if (n.type === 'text') return n.text ?? '';
    if (n.type === 'hardBreak') return ' ';
    if (n.type === 'wikilink') return str(n.attrs?.label);
    if (n.type === 'dueDate') return str(n.attrs?.date) && shortDate(str(n.attrs?.date));
    return inlineText(n.content ?? []); // an inline node a newer Annoto wrote keeps its words
  }).join('');
}

const isInline = (n: Node): boolean => n.type === 'text' || n.type === 'hardBreak' || n.type === 'wikilink' || n.type === 'dueDate';
const LISTS: Record<string, LineKind> = { bulletList: 'bullet', orderedList: 'number', taskList: 'task' };

function linesOf(nodes: readonly Node[], depth: number, quoted: boolean): DocLine[] {
  return nodes.flatMap((n) => lineOf(n, depth, quoted));
}

function lineOf(node: Node, depth: number, quoted: boolean): DocLine[] {
  const a = node.attrs ?? {};
  const line = (kind: LineKind, text: string, extra: Partial<DocLine> = {}): DocLine[] =>
    [{ kind: quoted && kind === 'paragraph' ? 'quote' : kind, text, depth, ...extra }];
  switch (node.type) {
    case 'paragraph': return line('paragraph', inlineText(node.content ?? []));
    case 'heading': return line('heading', inlineText(node.content ?? []), { level: Math.min(Math.max(Number(a.level) || 1, 1), 3) });
    case 'blockquote': return linesOf(node.content ?? [], depth, true);
    case 'codeBlock': return inlineText(node.content ?? []).split('\n').flatMap((l) => line('code', l));
    case 'horizontalRule': return line('rule', '');
    case 'image': return line('media', str(a.alt) || str(a.caption) || 'Image');
    case 'audioNote': return line('media', str(a.title) || 'Audio note');
    case 'meetingRecording': return [...line('media', ['Recording', str(a.title)].filter(Boolean).join(': ')), ...linesOf(node.content ?? [], depth, quoted)];
    case 'decision': return line('paragraph', `Decision: ${str(a.name) || 'Untitled'}`);
    case 'tracker': return line('paragraph', `${str(a.name) || 'Tracker'}: ${Number(a.value) || 0} / ${Number(a.goal) || 0}`);
    case 'linkPreview': return line('paragraph', str(a.title) || str(a.url));
    case 'checklist': return [...line('paragraph', str(a.name) || 'Checklist'), ...linesOf(node.content ?? [], depth + 1, quoted)];
    case 'table': return (node.content ?? []).flatMap((row) => line('paragraph', (row.content ?? []).map((cell) => linesOf(cell.content ?? [], 0, false).map((l) => l.text).join(' ')).join(' | ')));
    default: break;
  }
  const listKind = LISTS[node.type];
  if (listKind) {
    const start = Number(a.start) || 1;
    return (node.content ?? []).flatMap((item, i) => {
      const [first, ...rest] = item.content ?? [];
      const head = first && !LISTS[first.type] ? lineOf(first, depth, false)[0]?.text ?? '' : '';
      const done = listKind === 'task' ? item.attrs?.state === 'done' || item.attrs?.checked === true : undefined;
      return [
        ...line(listKind, head, { ...(listKind === 'number' ? { level: start + i } : {}), ...(done !== undefined ? { done } : {}) }),
        ...linesOf(first && LISTS[first.type] ? [first, ...rest] : rest, depth + 1, quoted),
      ];
    });
  }
  // A block this build does not know (#62), or a checklist, decision, tracker: its words.
  const kids = node.content ?? [];
  if (!kids.length) return [];
  return kids.some(isInline) ? line('paragraph', inlineText(kids)) : linesOf(kids, depth, quoted);
}

/** The note as lines a person reads: headings, list items and to-dos, quotes, code lines. Empty paragraphs go. */
export function docLines(doc: Node): DocLine[] {
  return linesOf(doc.content ?? [], 0, false).filter((l) => l.text.trim() !== '' || l.kind === 'rule');
}

const keyOf = (l: DocLine): string => `${l.kind}|${l.level ?? ''}|${l.done ? 1 : 0}|${l.text}`;
const tokens = (text: string): string[] => text.split(/(\s+)/).filter(Boolean);

/** Changes with only spaces between them, as one: "went from 38% to 41%" gone and "rose 3%" come reads better than the
 *  same words taking turns. The parts still spell both texts, in order. */
function grouped(parts: readonly DiffPart[]): DiffPart[] {
  const out: DiffPart[] = [];
  let run = { removed: '', added: '', space: '' };
  const flush = () => {
    if (run.removed) out.push({ op: 'removed', text: run.removed });
    if (run.added) out.push({ op: 'added', text: run.added });
    if (run.space) out.push({ op: 'same', text: run.space });
    run = { removed: '', added: '', space: '' };
  };
  for (const part of parts) {
    if (part.op === 'same') {
      if (!part.text.trim() && (run.removed || run.added)) run = { ...run, space: run.space + part.text };
      else {
        flush();
        out.push(part);
      }
      continue;
    }
    // The spaces since the last change belong to both texts.
    const { removed, added, space } = run;
    run = { removed: removed + space, added: added + space, space: '', [part.op]: (part.op === 'removed' ? removed : added) + space + part.text };
  }
  flush();
  return out;
}

/** Edits inside one line, word by word; null when the two share too little to read as one line edited. */
export function wordDiff(before: string, after: string): DiffPart[] | null {
  const a = tokens(before);
  const b = tokens(after);
  const parts: DiffPart[] = [];
  let common = 0;
  for (const h of diffComm(a, b)) {
    if (h.common) {
      common += h.common.filter((t) => t.trim()).length;
      parts.push({ op: 'same', text: h.common.join('') });
    } else {
      if (h.buffer1.length) parts.push({ op: 'removed', text: h.buffer1.join('') });
      if (h.buffer2.length) parts.push({ op: 'added', text: h.buffer2.join('') });
    }
  }
  const words = Math.max(a.filter((t) => t.trim()).length, b.filter((t) => t.trim()).length);
  return words > 0 && common / words >= 0.5 ? grouped(parts) : null;
}

/** What changed from `older` to `newer`: each line kept, added or removed, and a line edited word by word. */
export function diffLines(older: readonly DocLine[], newer: readonly DocLine[]): DiffRow[] {
  const rows: DiffRow[] = [];
  let i = 0;
  let j = 0;
  for (const h of diffComm(older.map(keyOf), newer.map(keyOf))) {
    if (h.common) {
      for (let k = 0; k < h.common.length; k++) rows.push({ op: 'same', line: newer[j + k] });
      i += h.common.length;
      j += h.common.length;
      continue;
    }
    const gone = older.slice(i, i + h.buffer1.length);
    const came = newer.slice(j, j + h.buffer2.length);
    i += gone.length;
    j += came.length;
    const paired = Math.min(gone.length, came.length);
    const removed: DocLine[] = [];
    const added: DocLine[] = [];
    for (let k = 0; k < paired; k++) {
      const parts = gone[k].kind === came[k].kind ? wordDiff(gone[k].text, came[k].text) : null;
      if (parts) rows.push({ op: 'changed', line: came[k], parts });
      else {
        removed.push(gone[k]);
        added.push(came[k]);
      }
    }
    rows.push(
      ...[...removed, ...gone.slice(paired)].map((line) => ({ op: 'removed' as const, line })),
      ...[...added, ...came.slice(paired)].map((line) => ({ op: 'added' as const, line })),
    );
  }
  return rows;
}
