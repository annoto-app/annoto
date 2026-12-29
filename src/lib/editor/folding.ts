import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { AllSelection, NodeSelection, Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import { dsIconElement } from '../icons/dsIconDom';
import { namesAt, readFolds, writeFolds } from './foldStore';

// Folding a heading hides what follows it, up to the next heading of the same or a higher level; a closed toggle
// hides the lines under its first. Which headings are folded and which toggles are open is this device's view of
// the note, never the note: it is kept per note in localStorage (foldStore.ts), so opening and closing make no edit
// and sync nothing. Find, the outline and a caret that lands in a hidden part open it.

type Dispatch = ((tr: Transaction) => void) | undefined;
type FoldMeta = { toggle: number } | { reveal: number };

export interface Section {
  /** Where the hidden part starts: right after the heading or the toggle's first line. */
  from: number;
  /** Where it ends; equal to `from` when there is nothing under it. */
  to: number;
}

interface FoldState {
  /** Positions of the folded headings. */
  folded: readonly number[];
  /** Positions of the open toggles (a toggle is closed until opened). */
  open: readonly number[];
  /** What is hidden now. */
  hidden: readonly Section[];
  decorations: DecorationSet;
}

export const foldKey = new PluginKey<FoldState>('folding');

const isHeading = (node: PMNode | null | undefined): boolean => node?.type.name === 'heading';
const isToggle = (node: PMNode | null | undefined): boolean => node?.type.name === 'toggle';

/** What a heading at `pos` folds: the blocks after it in its parent, up to the next heading of its level or higher. */
export function sectionOf(doc: PMNode, pos: number): Section | null {
  const heading = doc.nodeAt(pos);
  if (!heading || !isHeading(heading)) return null;
  const $pos = doc.resolve(pos);
  const level = heading.attrs.level as number;
  const from = pos + heading.nodeSize;
  let to = from;
  for (let i = $pos.index() + 1; i < $pos.parent.childCount; i++) {
    const next = $pos.parent.child(i);
    if (isHeading(next) && (next.attrs.level as number) <= level) break;
    to += next.nodeSize;
  }
  return { from, to };
}

/** What the heading or toggle at `pos` hides when closed; null for any other block. */
export function foldRange(doc: PMNode, pos: number): Section | null {
  const node = doc.nodeAt(pos);
  if (!node || !isToggle(node)) return sectionOf(doc, pos);
  return { from: pos + 1 + node.firstChild!.nodeSize, to: pos + node.nodeSize - 1 };
}

/** A heading with words and something below it to fold. */
function canFold(doc: PMNode, pos: number): boolean {
  const section = sectionOf(doc, pos);
  return section !== null && section.to > section.from && doc.nodeAt(pos)!.content.size > 0;
}

const inside = (pos: number, s: Section): boolean => pos >= s.from && pos < s.to;

/** True when `pos` sits inside something folded or closed. */
export function isHidden(state: EditorState, pos: number): boolean {
  return (foldKey.getState(state)?.hidden ?? []).some((s) => inside(pos, s));
}

function chevron(closed: boolean, toggle: boolean) {
  return (view: EditorView, getPos: () => number | undefined): HTMLElement => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = toggle ? 'fold-toggle fold-toggle--block' : 'fold-toggle';
    button.contentEditable = 'false';
    button.tabIndex = -1; // the keyboard opens and closes with ⌘.
    const label = toggle ? (closed ? 'Open toggle' : 'Close toggle') : closed ? 'Unfold section' : 'Fold section';
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-expanded', String(!closed));
    button.appendChild(dsIconElement('ChevDown', 16));
    button.addEventListener('mousedown', (e) => e.preventDefault()); // the caret stays where it is
    button.addEventListener('click', () => {
      const at = getPos(); // inside the heading, or inside the toggle's first line
      if (at !== undefined) toggleFold(view.state, at - (toggle ? 2 : 1), view.dispatch);
    });
    return button;
  };
}

/** An open toggle with nothing under its first line says so; a click starts a line there. */
function emptyToggle(view: EditorView, getPos: () => number | undefined): HTMLElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'toggle-empty';
  button.contentEditable = 'false';
  button.tabIndex = -1; // ↵ at the end of the first line does the same
  button.textContent = 'Empty toggle. Click to write inside.';
  button.addEventListener('mousedown', (e) => e.preventDefault());
  button.addEventListener('click', () => {
    const at = getPos();
    if (at === undefined) return;
    const tr = view.state.tr.insert(at, view.state.schema.nodes.paragraph.create());
    view.dispatch(tr.setSelection(TextSelection.create(tr.doc, at + 1)));
    view.focus();
  });
  return button;
}

const widget = (pos: number, toDOM: (view: EditorView, getPos: () => number | undefined) => HTMLElement, key: string, side: number) =>
  Decoration.widget(pos, toDOM, { side, key, ignoreSelection: true, stopEvent: () => true });

/** The chevrons, the classes and what is hidden, for `folded` headings and `open` toggles. */
function build(doc: PMNode, folded: readonly number[], open: readonly number[]): Pick<FoldState, 'hidden' | 'decorations'> {
  const decorations: Decoration[] = [];
  const closed: number[] = [...folded];
  doc.descendants((node, pos) => {
    if (isHeading(node)) {
      const isFolded = folded.includes(pos);
      if (canFold(doc, pos)) decorations.push(widget(pos + 1, chevron(isFolded, false), `fold-${isFolded}`, -1));
      if (isFolded) decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: 'is-folded' }));
      return false;
    }
    if (isToggle(node)) {
      const isOpen = open.includes(pos);
      decorations.push(widget(pos + 2, chevron(!isOpen, true), `toggle-${isOpen}`, -1));
      if (isOpen) decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: 'is-open' }));
      if (isOpen && node.childCount === 1) decorations.push(widget(pos + 1 + node.firstChild!.nodeSize, emptyToggle, 'toggle-empty', 1));
      if (!isOpen) closed.push(pos);
    }
    return !node.isTextblock;
  });
  const hidden = closed.map((pos) => foldRange(doc, pos)!).filter((s) => s.to > s.from);
  const done = new Set<number>();
  for (const { from, to } of hidden) {
    for (let at = from; at < to; ) {
      const node = doc.nodeAt(at)!;
      if (!done.has(at)) decorations.push(Decoration.node(at, at + node.nodeSize, { class: 'fold-hidden' }));
      done.add(at);
      at += node.nodeSize;
    }
  }
  return { hidden, decorations: DecorationSet.create(doc, decorations) };
}

function stateOf(doc: PMNode, folded: readonly number[], open: readonly number[]): FoldState {
  return { folded, open, ...build(doc, folded, open) };
}

/** `positions` after `tr`, moved with the edit; those whose block is gone or no longer `keep` drop out. */
function mapped(positions: readonly number[], tr: Transaction, keep: (pos: number) => boolean): number[] {
  const out = new Set<number>();
  for (const pos of positions) {
    const { pos: at, deleted } = tr.mapping.mapResult(pos);
    if (!deleted && keep(at)) out.add(at);
  }
  return [...out];
}

/** The toggles around `pos` whose closed part holds it. */
function togglesHiding(doc: PMNode, pos: number): number[] {
  const $pos = doc.resolve(pos);
  const out: number[] = [];
  for (let d = $pos.depth; d > 0; d--) {
    if (isToggle($pos.node(d)) && inside(pos, foldRange(doc, $pos.before(d))!)) out.push($pos.before(d));
  }
  return out;
}

function nextState(prev: FoldState, tr: Transaction): FoldState {
  const meta = tr.getMeta(foldKey) as FoldMeta | undefined;
  if (!meta && !tr.docChanged) return prev;
  const { doc } = tr;
  let folded = tr.docChanged ? mapped(prev.folded, tr, (p) => canFold(doc, p)) : prev.folded;
  let open = tr.docChanged ? mapped(prev.open, tr, (p) => isToggle(doc.nodeAt(p))) : prev.open;
  const flip = (list: readonly number[], pos: number) => (list.includes(pos) ? list.filter((p) => p !== pos) : [...list, pos]);
  if (meta && 'toggle' in meta) {
    if (isToggle(doc.nodeAt(meta.toggle))) open = flip(open, meta.toggle);
    else if (folded.includes(meta.toggle) || canFold(doc, meta.toggle)) folded = flip(folded, meta.toggle);
  } else if (meta) {
    folded = folded.filter((p) => !inside(meta.reveal, sectionOf(doc, p)!));
    open = [...new Set([...open, ...togglesHiding(doc, meta.reveal)])];
  }
  return stateOf(doc, folded, open);
}

/** True when the heading or toggle at `pos` shows only its first line. */
function isClosed(state: EditorState, pos: number): boolean {
  const fold = foldKey.getState(state);
  return isToggle(state.doc.nodeAt(pos)) ? !fold?.open.includes(pos) : fold?.folded.includes(pos) ?? false;
}

/** Folds the heading at `pos` or closes the toggle there, or opens it again. A caret in what it hides moves to the end
 *  of its first line. */
export function toggleFold(state: EditorState, pos: number, dispatch: Dispatch): boolean {
  const closing = !isClosed(state, pos);
  if (closing && !isToggle(state.doc.nodeAt(pos)) && !canFold(state.doc, pos)) return false;
  if (dispatch) {
    const tr = state.tr.setMeta(foldKey, { toggle: pos });
    const range = foldRange(state.doc, pos)!;
    if (closing && inside(state.selection.from, range)) tr.setSelection(TextSelection.create(state.doc, range.from - 1));
    dispatch(tr);
  }
  return true;
}

/** The innermost heading or toggle the caret is in, or whose section holds it (the nearest heading above it). */
function foldAtCaret(state: EditorState): number | null {
  const { $head } = state.selection;
  for (let d = $head.depth; d > 0; d--) {
    if (isHeading($head.node(d)) || isToggle($head.node(d))) return $head.before(d);
    const parent = $head.node(d - 1);
    let pos = $head.before(d);
    for (let i = $head.index(d - 1) - 1; i >= 0; i--) {
      pos -= parent.child(i).nodeSize;
      if (isHeading(parent.child(i))) return pos;
    }
  }
  return null;
}

/** ⌘. : fold or unfold the section the caret is in, or open or close its toggle. */
export function toggleFoldAtCaret(state: EditorState, dispatch: Dispatch): boolean {
  const pos = foldAtCaret(state);
  return pos !== null && toggleFold(state, pos, dispatch);
}

/** On the transaction that asks for a position to be seen: a closed block around it opens itself. */
export const REVEAL_META = 'reveal';

/** Opens whatever hides `pos` (a find match). */
export function revealPos(view: EditorView, pos: number): void {
  const tr = view.state.tr.setMeta(REVEAL_META, pos);
  view.dispatch(isHidden(view.state, pos) ? tr.setMeta(foldKey, { reveal: pos }) : tr);
}

/** This device's folds and open toggles in `doc` for `noteId`. */
export function loadFolds(noteId: string, doc: PMNode): { folded: number[]; open: number[] } {
  const remembered = readFolds(noteId, doc);
  return {
    folded: remembered.filter((p) => canFold(doc, p)),
    open: remembered.filter((p) => isToggle(doc.nodeAt(p))),
  };
}

export interface FoldingOptions {
  /** The note whose folds this device remembers; none, and folds last until the editor closes. */
  noteId: string | null;
}

/** Folding in the doc editor: the chevron beside a heading or a toggle's first line, ⌘. at the caret. */
export const Folding = Extension.create<FoldingOptions>({
  name: 'folding',
  addOptions: () => ({ noteId: null }),
  addKeyboardShortcuts() {
    return {
      'Mod-.': ({ editor }) => toggleFoldAtCaret(editor.state, editor.view.dispatch),
    };
  },
  addProseMirrorPlugins() {
    const { noteId } = this.options;
    const flipped = (s: FoldState | undefined) => [...(s?.folded ?? []), ...(s?.open ?? [])];
    return [
      new Plugin<FoldState>({
        key: foldKey,
        state: {
          init: (_config, state) => {
            const { folded, open } = noteId ? loadFolds(noteId, state.doc) : { folded: [], open: [] };
            return stateOf(state.doc, folded, open);
          },
          apply: (tr, prev) => nextState(prev, tr),
        },
        props: { decorations: (state) => foldKey.getState(state)?.decorations },
        // A caret, or a selected block, that lands in a hidden part opens it: nothing is ever typed out of sight.
        appendTransaction(trs, _old, state) {
          const { selection } = state;
          if (!trs.some((tr) => tr.selectionSet || tr.docChanged) || selection instanceof AllSelection) return null;
          const at = selection instanceof NodeSelection ? selection.from : selection.head;
          return isHidden(state, at) ? state.tr.setMeta(foldKey, { reveal: at }) : null;
        },
        view: (view) => {
          // What is stored, so typing in a note with folds writes only when a name changes.
          let saved = namesAt(view.state.doc, flipped(foldKey.getState(view.state))).join('\n');
          return {
            update(v, prev) {
              const now = foldKey.getState(v.state);
              if (!noteId || now === foldKey.getState(prev) || (flipped(now).length === 0 && saved === '')) return;
              const names = namesAt(v.state.doc, flipped(now));
              if (names.join('\n') === saved) return;
              saved = names.join('\n');
              writeFolds(noteId, names);
            },
          };
        },
      }),
    ];
  },
});
