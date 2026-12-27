import type { Node as PMNode, ResolvedPos } from '@tiptap/pm/model';
import { closeHistory } from '@tiptap/pm/history';
import { NodeSelection, Selection, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { foldKey } from './folding';

// Moving a block anywhere in a note (the handle in the margin, blockHandle.ts). A block is a line of the outline: a
// child of the doc or of a toggle (under its first line), or a list item with what is nested in it. Lists, table cells
// and a recording's turns are not blocks of their own.

const LISTS = new Set(['bulletList', 'orderedList', 'taskList']);
const ITEMS = new Set(['listItem', 'taskItem']);
/** Nothing inside these has a handle or takes a drop. */
const SEALED = new Set(['table', 'meetingRecording']);

const isItem = (node: PMNode): boolean => ITEMS.has(node.type.name);
const takesBlocks = (node: PMNode): boolean => node.type.name === 'doc' || node.type.name === 'toggle';

/** A place a block can go: the position between two siblings, in the document as it is. */
export interface Gap {
  at: number;
  /** A list item landing outside a list goes into a new one of its own kind. */
  wrap: boolean;
}

function isBlock(node: PMNode, parent: PMNode, index: number): boolean {
  if (isItem(node)) return true;
  if (LISTS.has(node.type.name) || !takesBlocks(parent)) return false;
  return parent.type.name !== 'toggle' || index > 0;
}

/** Where every block of the note starts, in reading order. */
export function blockPositions(doc: PMNode): number[] {
  const out: number[] = [];
  doc.descendants((node, pos, parent, index) => {
    if (isBlock(node, parent!, index)) out.push(pos);
    return !node.isTextblock && !SEALED.has(node.type.name);
  });
  return out;
}

interface Source {
  from: number;
  node: PMNode;
  /** What leaves the document: the block, or the whole list when it was its only item. */
  cut: { from: number; to: number };
  /** The list an item comes from. */
  list: PMNode | null;
}

function sourceAt(doc: PMNode, from: number): Source | null {
  const $from = doc.resolve(from);
  const node = $from.nodeAfter;
  if (!node || !isBlock(node, $from.parent, $from.index())) return null;
  const whole = { from, node, cut: { from, to: from + node.nodeSize }, list: null };
  if (!isItem(node)) return whole;
  const list = $from.parent;
  if (list.childCount > 1) return { ...whole, list };
  const above = $from.node(-1);
  const index = $from.index(-1);
  // A card or a quote that holds only this list cannot lose it: the item stays.
  if (!above.canReplace(index, index + 1)) return null;
  return { ...whole, list, cut: { from: $from.before(), to: $from.after() } };
}

/** Bulleted and numbered items swap lists; to-dos only ever sit among to-dos. */
const sameFamily = (list: PMNode, item: PMNode): boolean => (list.type.name === 'taskList') === (item.type.name === 'taskItem');

/** Whether the dragged block may sit at `index` of `parent`, and whether it needs a list around it there. */
function gapIn(parent: PMNode, index: number, src: Source): { wrap: boolean } | null {
  if (LISTS.has(parent.type.name)) {
    return src.list && parent.canReplaceWith(index, index, src.node.type) ? { wrap: false } : null;
  }
  if (!takesBlocks(parent) || (parent.type.name === 'toggle' && index === 0)) return null;
  if (!src.list) return parent.canReplaceWith(index, index, src.node.type) ? { wrap: false } : null;
  // Beside a list it could join, the place inside that list is the one offered.
  const joins = [index - 1, index].some((i) => {
    const next = i >= 0 && i < parent.childCount ? parent.child(i) : null;
    return next !== null && LISTS.has(next.type.name) && sameFamily(next, src.node);
  });
  return !joins && parent.canReplaceWith(index, index, src.list.type) ? { wrap: true } : null;
}

/** Every place the block at `from` may be dropped, its own included. */
export function dropGaps(doc: PMNode, from: number): Gap[] {
  const src = sourceAt(doc, from);
  if (!src) return [];
  const out: Gap[] = [];
  const inside = src.from + src.node.nodeSize;
  const visit = (parent: PMNode, start: number) => {
    let at = start;
    for (let i = 0; i <= parent.childCount; i++) {
      const gap = at <= src.from || at >= inside ? gapIn(parent, i, src) : null;
      if (gap) out.push({ at, ...gap });
      if (i === parent.childCount) return;
      const child = parent.child(i);
      if (!child.isTextblock && !child.isAtom && !SEALED.has(child.type.name)) visit(child, at + 1);
      at += child.nodeSize;
    }
  };
  visit(doc, 0);
  return out;
}

/** The first place inside the block at `pos` where a caret can sit: the end of its first line. */
function caretFor(doc: PMNode, pos: number): Selection {
  const node = doc.nodeAt(pos)!;
  if (node.isTextblock) return TextSelection.create(doc, pos + node.nodeSize - 1);
  if (node.isAtom) return NodeSelection.create(doc, pos);
  const first: ResolvedPos = Selection.findFrom(doc.resolve(pos + 1), 1, true)!.$from;
  return TextSelection.create(doc, first.end());
}

/** The selection goes along when it was in the block; otherwise it moves into it, so keys and ⌘Z act there. */
function selectionAfter(state: EditorState, tr: Transaction, src: Source, pos: number): Selection {
  const { selection } = state;
  const end = src.from + src.node.nodeSize;
  if (selection.from < src.from || selection.to > end) return caretFor(tr.doc, pos);
  if (selection instanceof NodeSelection) return NodeSelection.create(tr.doc, pos + selection.from - src.from);
  return TextSelection.create(tr.doc, pos + selection.anchor - src.from, pos + selection.head - src.from);
}

function moveTransaction(state: EditorState, src: Source, gap: Gap): Transaction | null {
  const { node, list, cut } = src;
  const insert = gap.wrap ? list!.type.create(list!.attrs, node) : node;
  // In first, out second: a document is never left without a block in between.
  const tr = state.tr.insert(gap.at, insert);
  tr.delete(tr.mapping.map(cut.from, 1), tr.mapping.map(cut.to, -1));
  if (tr.doc.eq(state.doc)) return null;
  const pos = tr.mapping.slice(1).map(gap.at, -1) + (gap.wrap ? 1 : 0);
  tr.setSelection(selectionAfter(state, tr, src, pos));
  // An open toggle stays open where it lands (its old position is gone, and with it what the device remembered).
  if (foldKey.getState(state)?.open.includes(src.from)) tr.setMeta(foldKey, { toggle: pos });
  return closeHistory(tr);
}

/**
 * Moves the block at `from` to the gap at `to`, content and attributes untouched, as one undo step. False, with
 * nothing dispatched, when `to` is not a place for it or is where it already is.
 */
export function moveBlockTo(state: EditorState, from: number, to: number, dispatch: (tr: Transaction) => void): boolean {
  const src = sourceAt(state.doc, from);
  if (!src || to === from || to === from + src.node.nodeSize) return false;
  const gap = dropGaps(state.doc, from).find((g) => g.at === to);
  const tr = gap ? moveTransaction(state, src, gap) : null;
  if (tr) dispatch(tr);
  return tr !== null;
}
