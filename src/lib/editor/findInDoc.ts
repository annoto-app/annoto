import { Extension, type Editor } from '@tiptap/core';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as PMNode } from '@tiptap/pm/model';

/** A match's range in the doc. */
export interface FindMatch {
  from: number;
  to: number;
}

export interface FindState {
  query: string;
  matches: FindMatch[];
  /** Index of the highlighted match; 0 when there are none. */
  current: number;
}

const EMPTY: FindState = { query: '', matches: [], current: 0 };
/** Stands for a chip, a date or any other inline node: it keeps positions right and never matches typed text. */
const OBJECT_CHAR = '\uFFFC';

export const findKey = new PluginKey<FindState>('findInDoc');

/** Lowercase that keeps the length: a letter whose lowercase is longer (İ) stays as it is. */
const fold = (c: string) => {
  const lower = c.toLowerCase();
  return lower.length === c.length ? lower : c;
};

export const foldCase = (text: string): string => Array.from(text, fold).join('');

/** Where `needle` starts in `text`, one after the other; both already folded. */
export function occurrences(text: string, needle: string): number[] {
  const out: number[] = [];
  for (let i = text.indexOf(needle); i >= 0; i = text.indexOf(needle, i + needle.length)) out.push(i);
  return out;
}

/** Every place `query` appears in the doc's text, ignoring case, within one paragraph or heading each, in order. */
export function findMatches(doc: PMNode, query: string): FindMatch[] {
  const needle = foldCase(query);
  if (!needle) return [];
  const out: FindMatch[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    let text = '';
    const at: number[] = []; // at[i]: the doc position of text[i]
    node.forEach((child, offset) => {
      const start = pos + 1 + offset;
      if (child.isText) {
        const t = child.text ?? '';
        for (let i = 0; i < t.length; i++) at.push(start + i);
        text += foldCase(t);
      } else {
        at.push(start);
        text += OBJECT_CHAR;
      }
    });
    for (const i of occurrences(text, needle)) out.push({ from: at[i], to: at[i + needle.length - 1] + 1 });
    return false;
  });
  return out;
}

export function findState(state: EditorState): FindState {
  return findKey.getState(state) ?? EMPTY;
}

/** Sets the query and/or the highlighted match; the matches follow the doc as it changes. */
export function setFind(editor: Editor, patch: { query?: string; current?: number }): void {
  editor.view.dispatch(editor.state.tr.setMeta(findKey, patch));
}

/** The first match at or after `pos`, else the first one. */
export function matchFrom(matches: FindMatch[], pos: number): number {
  const i = matches.findIndex((m) => m.from >= pos);
  return i < 0 ? 0 : i;
}

/** Replaces the highlighted match and moves to the next one. */
export function replaceCurrent(editor: Editor, text: string): void {
  const { matches, current } = findState(editor.state);
  const m = matches[current];
  if (!m) return;
  editor.view.dispatch(editor.state.tr.insertText(text, m.from, m.to));
  // After the new text: a replacement that holds the query must not be found again at once.
  setFind(editor, { current: matchFrom(findState(editor.state).matches, m.from + text.length) });
}

/** Replaces every match, as one step for Undo. */
export function replaceAll(editor: Editor, text: string): void {
  const { matches } = findState(editor.state);
  if (matches.length === 0) return;
  const tr = editor.state.tr;
  for (const m of [...matches].reverse()) tr.insertText(text, m.from, m.to);
  editor.view.dispatch(tr);
}

/** Highlights what Find in page looks for in the note (FindBar drives it). */
export const FindInDoc = Extension.create({
  name: 'findInDoc',
  addProseMirrorPlugins() {
    return [
      new Plugin<FindState>({
        key: findKey,
        state: {
          init: () => EMPTY,
          apply(tr, prev) {
            const patch = tr.getMeta(findKey) as { query?: string; current?: number } | undefined;
            if (!patch && !tr.docChanged) return prev;
            const query = patch?.query ?? prev.query;
            const matches = patch?.query !== undefined || tr.docChanged ? findMatches(tr.doc, query) : prev.matches;
            const wanted = patch?.current ?? prev.current;
            return { query, matches, current: matches.length ? Math.min(Math.max(wanted, 0), matches.length - 1) : 0 };
          },
        },
        props: {
          decorations(state) {
            const { matches, current } = findState(state);
            if (matches.length === 0) return null;
            return DecorationSet.create(
              state.doc,
              matches.map((m, i) => Decoration.inline(m.from, m.to, { class: i === current ? 'find-match find-match--current' : 'find-match' })),
            );
          },
        },
      }),
    ];
  },
});
