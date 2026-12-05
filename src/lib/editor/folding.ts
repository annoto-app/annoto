import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { AllSelection, NodeSelection, Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import { dsIconElement } from '../icons/dsIconDom';

// Folding a heading hides what follows it, up to the next heading of the same or a higher level. Which
// headings are folded is this device's view of the note, never the note: it is kept per note in
// localStorage, so folding makes no edit and syncs nothing. Find, the outline and a caret that lands in a
// folded part open it again.

type Dispatch = ((tr: Transaction) => void) | undefined;
type FoldMeta = { toggle: number } | { reveal: number };

interface FoldState {
  /** Positions of the folded headings. */
  folded: readonly number[];
  decorations: DecorationSet;
}

export const foldKey = new PluginKey<FoldState>('folding');

export interface Section {
  /** Right after the heading. */
  from: number;
  /** The end of the last block it folds; equal to `from` when nothing follows the heading. */
  to: number;
}

/** What a heading at `pos` folds: the blocks after it in its parent, up to the next heading of its level or higher. */
export function sectionOf(doc: PMNode, pos: number): Section | null {
  const heading = doc.nodeAt(pos);
  if (heading?.type.name !== 'heading') return null;
  const $pos = doc.resolve(pos);
  const level = heading.attrs.level as number;
  const from = pos + heading.nodeSize;
  let to = from;
  for (let i = $pos.index() + 1; i < $pos.parent.childCount; i++) {
    const next = $pos.parent.child(i);
    if (next.type.name === 'heading' && (next.attrs.level as number) <= level) break;
    to += next.nodeSize;
  }
  return { from, to };
}

/** A heading with words and something below it to fold. */
function canFold(doc: PMNode, pos: number): boolean {
  const section = sectionOf(doc, pos);
  return section !== null && section.to > section.from && doc.nodeAt(pos)!.content.size > 0;
}

/** True when `pos` sits inside something the folds hide. */
export function isHidden(state: EditorState, pos: number): boolean {
  return (foldKey.getState(state)?.folded ?? []).some((h) => {
    const s = sectionOf(state.doc, h);
    return s !== null && pos >= s.from && pos < s.to;
  });
}

function chevron(folded: boolean) {
  return (view: EditorView, getPos: () => number | undefined): HTMLElement => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'fold-toggle';
    button.contentEditable = 'false';
    button.tabIndex = -1; // the keyboard folds with ⌘. from the heading
    button.setAttribute('aria-label', folded ? 'Unfold section' : 'Fold section');
    button.setAttribute('aria-expanded', String(!folded));
    button.appendChild(dsIconElement('ChevDown', 16));
    button.addEventListener('mousedown', (e) => e.preventDefault()); // the caret stays where it is
    button.addEventListener('click', () => {
      const at = getPos();
      if (at !== undefined) toggleFold(view.state, at - 1, view.dispatch);
    });
    return button;
  };
}

function decorate(doc: PMNode, folded: readonly number[]): DecorationSet {
  const decorations: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name !== 'heading') return !node.isTextblock;
    if (canFold(doc, pos)) {
      const isFolded = folded.includes(pos);
      decorations.push(Decoration.widget(pos + 1, chevron(isFolded), { side: -1, key: `fold-${isFolded}`, ignoreSelection: true, stopEvent: () => true }));
    }
    return false;
  });
  const hidden = new Set<number>();
  for (const pos of folded) {
    const { from, to } = sectionOf(doc, pos)!;
    decorations.push(Decoration.node(pos, from, { class: 'is-folded' }));
    for (let at = from; at < to; ) {
      const node = doc.nodeAt(at)!;
      if (!hidden.has(at)) decorations.push(Decoration.node(at, at + node.nodeSize, { class: 'fold-hidden' }));
      hidden.add(at);
      at += node.nodeSize;
    }
  }
  return DecorationSet.create(doc, decorations);
}

/** The folds after `tr`: moved with the edit, without a heading that is gone or has nothing left to fold. */
function mapFolds(folded: readonly number[], tr: Transaction): number[] {
  const out = new Set<number>();
  for (const pos of folded) {
    const { pos: at, deleted } = tr.mapping.mapResult(pos);
    if (!deleted && canFold(tr.doc, at)) out.add(at);
  }
  return [...out];
}

function nextState(prev: FoldState, tr: Transaction): FoldState {
  const meta = tr.getMeta(foldKey) as FoldMeta | undefined;
  if (!meta && !tr.docChanged) return prev;
  let folded = tr.docChanged ? mapFolds(prev.folded, tr) : prev.folded;
  if (meta && 'toggle' in meta) {
    folded = folded.includes(meta.toggle) ? folded.filter((p) => p !== meta.toggle) : canFold(tr.doc, meta.toggle) ? [...folded, meta.toggle] : folded;
  } else if (meta) {
    folded = folded.filter((p) => {
      const s = sectionOf(tr.doc, p)!;
      return meta.reveal < s.from || meta.reveal >= s.to;
    });
  }
  return { folded, decorations: decorate(tr.doc, folded) };
}

/** Folds the heading at `pos`, or unfolds it. A caret inside what it folds moves to the end of the heading. */
export function toggleFold(state: EditorState, pos: number, dispatch: Dispatch): boolean {
  const isFolded = foldKey.getState(state)?.folded.includes(pos) ?? false;
  if (!isFolded && !canFold(state.doc, pos)) return false;
  if (dispatch) {
    const tr = state.tr.setMeta(foldKey, { toggle: pos });
    const section = sectionOf(state.doc, pos)!;
    const { from } = state.selection;
    if (!isFolded && from >= section.from && from < section.to) tr.setSelection(TextSelection.create(state.doc, section.from - 1));
    dispatch(tr);
  }
  return true;
}

/** The heading the caret is in, else the nearest heading above it in the same parent (whose section holds the caret). */
function headingAtCaret(state: EditorState): number | null {
  const { $head } = state.selection;
  for (let d = $head.depth; d > 0; d--) if ($head.node(d).type.name === 'heading') return $head.before(d);
  for (let d = $head.depth; d > 0; d--) {
    const parent = $head.node(d - 1);
    let pos = $head.before(d);
    for (let i = $head.index(d - 1) - 1; i >= 0; i--) {
      pos -= parent.child(i).nodeSize;
      if (parent.child(i).type.name === 'heading') return pos;
    }
  }
  return null;
}

/** ⌘. : fold or unfold the section the caret is in. */
export function toggleFoldAtCaret(state: EditorState, dispatch: Dispatch): boolean {
  const pos = headingAtCaret(state);
  return pos !== null && toggleFold(state, pos, dispatch);
}

/** Opens whatever hides `pos` (a find match, a heading the outline jumps to). */
export function revealPos(view: EditorView, pos: number): void {
  if (isHidden(view.state, pos)) view.dispatch(view.state.tr.setMeta(foldKey, { reveal: pos }));
}

// ── this device's folds, per note ───────────────────────────────────────────
const STORE_KEY = 'annoto-folds';

/** A short hash of a heading's words: the stored folds name headings without keeping their text. */
function hashOf(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

/** Every heading's position with a name that survives edits elsewhere in the note: level, words, and which of the same. */
function headingNames(doc: PMNode): { pos: number; name: string }[] {
  const seen = new Map<string, number>();
  const out: { pos: number; name: string }[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name !== 'heading') return !node.isTextblock;
    const base = `${String(node.attrs.level)}:${hashOf(node.textContent)}`;
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    out.push({ pos, name: `${base}:${n}` });
    return false;
  });
  return out;
}

function readStore(): Record<string, string[]> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    // The storage is not trusted: only lists of strings.
    return Object.fromEntries(Object.entries(parsed).filter(([, v]) => Array.isArray(v) && v.every((s) => typeof s === 'string'))) as Record<string, string[]>;
  } catch {
    return {};
  }
}

/** The folded headings this device remembers for `noteId`, as positions in `doc`. */
export function loadFolds(noteId: string, doc: PMNode): number[] {
  const names = new Set(readStore()[noteId] ?? []);
  return headingNames(doc).filter((h) => names.has(h.name) && canFold(doc, h.pos)).map((h) => h.pos);
}

/** The names `folded` stores under: what loadFolds finds the headings by. */
function namesOf(doc: PMNode, folded: readonly number[]): string[] {
  return headingNames(doc).filter((h) => folded.includes(h.pos)).map((h) => h.name);
}

/** Remembers `names` for `noteId` on this device; a note with none leaves the store. */
function writeFolds(noteId: string, names: string[]): void {
  const { [noteId]: _old, ...rest } = readStore();
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(names.length ? { ...rest, [noteId]: names } : rest));
  } catch {
    /* storage blocked: the folds last until the note closes */
  }
}

export interface FoldingOptions {
  /** The note whose folds this device remembers; none, and folds last until the editor closes. */
  noteId: string | null;
}

/** Folding headings in the doc editor: the chevron beside a heading, ⌘. at the caret. */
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
    return [
      new Plugin<FoldState>({
        key: foldKey,
        state: {
          init: (_config, state) => {
            const folded = noteId ? loadFolds(noteId, state.doc) : [];
            return { folded, decorations: decorate(state.doc, folded) };
          },
          apply: (tr, prev) => nextState(prev, tr),
        },
        props: { decorations: (state) => foldKey.getState(state)?.decorations },
        // A caret, or a selected block, that lands in a folded part opens it: nothing is ever typed out of sight.
        appendTransaction(trs, _old, state) {
          const { selection } = state;
          if (!trs.some((tr) => tr.selectionSet || tr.docChanged) || selection instanceof AllSelection) return null;
          const at = selection instanceof NodeSelection ? selection.from : selection.head;
          return isHidden(state, at) ? state.tr.setMeta(foldKey, { reveal: at }) : null;
        },
        view: (view) => {
          // What is stored, so typing in a note with folds writes only when a fold's name changes.
          let saved = namesOf(view.state.doc, foldKey.getState(view.state)?.folded ?? []).join('\n');
          return {
            update(v, prev) {
              const folded = foldKey.getState(v.state)?.folded ?? [];
              if (!noteId || foldKey.getState(v.state) === foldKey.getState(prev) || (folded.length === 0 && saved === '')) return;
              const names = namesOf(v.state.doc, folded);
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
