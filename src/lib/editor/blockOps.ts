import { Extension, type Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { NodeSelection, Plugin, TextSelection, type EditorState, type Selection, type Transaction } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';

/**
 * Whole-block operations for the doc editor's block handle and shortcuts.
 * ponytail: "block" = a top-level child of the doc; a list moves as one unit.
 * Per-item moves inside lists can come later if lists get long.
 */

type Dispatch = ((tr: Transaction) => void) | undefined;

/** Transaction meta: true enters / keeps block mode, false leaves it. */
export const BLOCK_MODE = 'blockMode';

export interface TopBlock {
  pos: number;
  node: PMNode;
}

/** The top-level block containing (or starting at) `pos`. */
export function topBlockAt(doc: PMNode, pos: number): TopBlock | null {
  const $pos = doc.resolve(Math.max(0, Math.min(pos, doc.content.size)));
  if ($pos.depth >= 1) return { pos: $pos.before(1), node: $pos.node(1) };
  const node = doc.nodeAt($pos.pos);
  return node ? { pos: $pos.pos, node } : null;
}

/** Swap the block at `pos` with its neighbour above (-1) or below (1). */
export function moveBlock(state: EditorState, pos: number, dir: -1 | 1, dispatch?: Dispatch): boolean {
  const block = topBlockAt(state.doc, pos);
  if (!block) return false;
  const index = state.doc.resolve(block.pos).index(0);
  const sibling = dir < 0 ? (index > 0 ? state.doc.child(index - 1) : null) : (index < state.doc.childCount - 1 ? state.doc.child(index + 1) : null);
  if (!sibling) return false;
  if (dispatch) {
    const target = dir < 0 ? block.pos - sibling.nodeSize : block.pos + sibling.nodeSize;
    const { selection } = state;
    const { from } = selection;
    const inside = from >= block.pos && from <= block.pos + block.node.nodeSize;
    const tr = state.tr.delete(block.pos, block.pos + block.node.nodeSize).insert(target, block.node);
    // Keep the block selected, or the caret where it was, now inside the moved block.
    if (selection instanceof NodeSelection && from === block.pos) tr.setSelection(NodeSelection.create(tr.doc, target)).setMeta(BLOCK_MODE, true);
    else if (inside) tr.setSelection(TextSelection.near(tr.doc.resolve(target + (from - block.pos))));
    dispatch(tr.scrollIntoView());
  }
  return true;
}

export function duplicateBlock(state: EditorState, pos: number, dispatch?: Dispatch): boolean {
  const block = topBlockAt(state.doc, pos);
  if (!block) return false;
  dispatch?.(state.tr.insert(block.pos + block.node.nodeSize, block.node.copy(block.node.content)));
  return true;
}

export function deleteBlock(state: EditorState, pos: number, dispatch?: Dispatch): boolean {
  const block = topBlockAt(state.doc, pos);
  if (!block) return false;
  if (dispatch) {
    const end = block.pos + block.node.nodeSize;
    // The doc needs at least one block: the last one becomes an empty paragraph.
    const tr = state.doc.childCount === 1
      ? state.tr.replaceWith(block.pos, end, state.schema.nodes.paragraph.create())
      : state.tr.delete(block.pos, end);
    tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(block.pos, tr.doc.content.size))));
    dispatch(tr);
  }
  return true;
}

/** Select the whole block containing `pos` (a NodeSelection: ⌫ deletes it, typing replaces it). */
export function selectBlock(state: EditorState, pos: number, dispatch?: Dispatch): boolean {
  const block = topBlockAt(state.doc, pos);
  if (!block) return false;
  dispatch?.(state.tr.setSelection(NodeSelection.create(state.doc, block.pos)).setMeta(BLOCK_MODE, true));
  return true;
}

/** The top-level block the selection has whole-selected, if any. */
export function selectedBlock(state: EditorState): TopBlock | null {
  const { selection } = state;
  return selection instanceof NodeSelection && selection.$from.depth === 0 ? { pos: selection.from, node: selection.node } : null;
}

/** A text position inside `block` (its last one), or null for blocks without text (divider, embeds, cards). */
function caretInside(state: EditorState, block: TopBlock): Selection | null {
  const end = block.pos + block.node.nodeSize;
  const sel = TextSelection.findFrom(state.doc.resolve(end), -1, true);
  return sel && sel.from > block.pos && sel.from < end ? sel : null;
}

interface BlockModeStorage { active: boolean }

/** Controls inside a card: a click there works the control, it doesn't select the block. */
const CONTROL = 'button, input, textarea, select, a, label, [role="slider"], [role="grid"], [contenteditable="true"]';

/** Click on a card (an atom block, e.g. image, audio note, tracker) → block mode on it. */
function clickCard(view: EditorView, node: PMNode, nodePos: number, event: MouseEvent): boolean {
  if (!node.isAtom || view.state.doc.resolve(nodePos).depth !== 0) return false;
  const control = (event.target as Element | null)?.closest?.(CONTROL);
  if (control && control !== view.dom) return true; // the control acts; leave the selection alone
  view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, nodePos)).setMeta(BLOCK_MODE, true));
  return true;
}

/** Click in the empty gap between two cards (no text either side) → an empty paragraph there. */
function clickGap(view: EditorView, pos: number, event: MouseEvent): boolean {
  if (event.target !== view.dom) return false; // on a node, not the editor's own background
  const $pos = view.state.doc.resolve(pos);
  if ($pos.depth !== 0) return false;
  const { nodeBefore, nodeAfter } = $pos;
  if (nodeBefore?.isTextblock || nodeAfter?.isTextblock || !(nodeBefore || nodeAfter)) return false;
  const tr = view.state.tr.insert(pos, view.state.schema.nodes.paragraph.create());
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, pos + 1)).scrollIntoView());
  return true;
}

/**
 * The block in "block mode" (toolbar + beam), or null. Block mode is entered
 * only with Esc — clicking a card (which also node-selects it) does not.
 */
export function activeBlock(editor: Editor): TopBlock | null {
  const { active } = (editor.storage as unknown as Record<string, BlockModeStorage>).blockKeymap;
  return active ? selectedBlock(editor.state) : null;
}

/**
 * Esc toggles block mode on the block at the caret: first Esc selects the whole
 * block, the next one leaves — to a caret inside the same block, or, for a block
 * without text, by leaving it selected (a caret would land in the block above,
 * and the next Esc would walk up). ⌥↑ / ⌥↓ move the block, ⌘D duplicates it.
 * Low priority so open suggestion menus get Esc first.
 */
export const BlockKeymap = Extension.create<Record<string, never>, BlockModeStorage>({
  name: 'blockKeymap',
  priority: 50,
  addStorage() {
    return { active: false };
  },
  onTransaction({ transaction: tr }) {
    const meta = tr.getMeta(BLOCK_MODE) as boolean | undefined;
    if (meta !== undefined) this.storage.active = meta;
    // Any other new selection (a click, arrows) or losing the node selection ends it.
    else if (tr.selectionSet || !(this.editor.state.selection instanceof NodeSelection)) this.storage.active = false;
  },
  addKeyboardShortcuts() {
    const at = (cmd: (s: EditorState, pos: number, d: Dispatch) => boolean) => ({ editor }: { editor: Editor }) =>
      cmd(editor.state, editor.state.selection.from, editor.view.dispatch);
    return {
      'Alt-ArrowUp': at((s, pos, d) => moveBlock(s, pos, -1, d)),
      'Alt-ArrowDown': at((s, pos, d) => moveBlock(s, pos, 1, d)),
      'Mod-d': at(duplicateBlock),
      Escape: ({ editor }) => {
        const { state, view } = editor;
        const block = activeBlock(editor);
        if (!block) return selectBlock(state, state.selection.from, view.dispatch);
        const caret = caretInside(state, block);
        view.dispatch(caret ? state.tr.setSelection(caret) : state.tr.setMeta(BLOCK_MODE, false));
        return true;
      },
    };
  },
});

/**
 * Clicks around cards: on a card → block mode; in the gap between two cards → an
 * empty paragraph. High priority: ProseMirror's gapcursor would otherwise take the
 * gap click and leave only a hard-to-see horizontal caret.
 */
export const CardClicks = Extension.create({
  name: 'cardClicks',
  priority: 1000,
  addProseMirrorPlugins() {
    return [new Plugin({ props: { handleClickOn: (view, _pos, node, nodePos, event) => clickCard(view, node, nodePos, event), handleClick: clickGap } })];
  },
});
