// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TextSelection } from '@tiptap/pm/state';
import { Folding, foldKey, isHidden, loadFolds, revealPos, sectionOf, toggleFold, toggleFoldAtCaret } from './folding';

const text = (t: string) => ({ type: 'text', text: t });
const h = (level: number, t: string) => ({ type: 'heading', attrs: { level }, content: t ? [text(t)] : [] });
const p = (t: string) => ({ type: 'paragraph', content: [text(t)] });
const editorWith = (noteId: string | null, ...content: object[]) =>
  new Editor({ extensions: [StarterKit, Folding.configure({ noteId })], content: { type: 'doc', content } });

/** The doc position of the node whose text is `t`. */
function at(editor: Editor, t: string): number {
  let found = -1;
  editor.state.doc.descendants((node, pos) => {
    if (found < 0 && node.isTextblock && node.textContent === t) found = pos;
    return found < 0;
  });
  return found;
}
const folded = (editor: Editor) => foldKey.getState(editor.state)!.folded;
const fold = (editor: Editor, t: string) => toggleFold(editor.state, at(editor, t), editor.view.dispatch);
const hiddenTexts = (editor: Editor) => [...editor.view.dom.querySelectorAll('.fold-hidden')].map((el) => el.textContent);

beforeEach(() => localStorage.clear());

describe('sectionOf', () => {
  it('runs to the next heading of the same or a higher level, past deeper ones', () => {
    const editor = editorWith(null, h(2, 'Goals'), p('one'), h(3, 'Detail'), p('two'), h(2, 'Next'), p('three'));
    const s = sectionOf(editor.state.doc, at(editor, 'Goals'))!;
    expect(editor.state.doc.textBetween(s.from, s.to, '|')).toBe('one|Detail|two');
  });

  it('is empty for a heading with nothing below it, and null for a paragraph', () => {
    const editor = editorWith(null, h(2, 'Goals'), h(1, 'Top'));
    const s = sectionOf(editor.state.doc, at(editor, 'Goals'))!;
    expect(s.to).toBe(s.from);
    expect(sectionOf(editor.state.doc, at(editor, 'Top'))).not.toBeNull();
    expect(sectionOf(editorWith(null, p('x')).state.doc, 0)).toBeNull();
  });
});

describe('Folding', () => {
  it('hides the section and shows it again', () => {
    const editor = editorWith(null, h(2, 'Goals'), p('one'), h(3, 'Detail'), p('two'), h(2, 'Next'), p('three'));
    expect(fold(editor, 'Goals')).toBe(true);
    expect(hiddenTexts(editor)).toEqual(['one', 'Detail', 'two']);
    expect(editor.view.dom.querySelector('.is-folded')?.textContent).toBe('Goals');
    fold(editor, 'Goals');
    expect(hiddenTexts(editor)).toEqual([]);
  });

  it('never changes the note', () => {
    const editor = editorWith(null, h(2, 'Goals'), p('one'));
    const before = editor.getJSON();
    let edits = 0;
    editor.on('update', () => { edits += 1; });
    fold(editor, 'Goals');
    expect(editor.getJSON()).toEqual(before);
    expect(edits).toBe(0);
  });

  it('offers a chevron only on a heading with words and something to fold', () => {
    const editor = editorWith(null, h(2, 'Goals'), p('one'), h(2, 'Empty'), h(2, ''), p('x'));
    const chevrons = [...editor.view.dom.querySelectorAll('.fold-toggle')];
    expect(chevrons.map((c) => c.closest('h2')?.textContent)).toEqual(['Goals']);
    expect(chevrons[0].getAttribute('aria-expanded')).toBe('true');
    expect(fold(editor, 'Empty')).toBe(false);
  });

  it('folds from the chevron and labels it for the new state', () => {
    const editor = editorWith(null, h(2, 'Goals'), p('one'));
    editor.view.dom.querySelector<HTMLButtonElement>('.fold-toggle')!.click();
    expect(hiddenTexts(editor)).toEqual(['one']);
    const chevron = editor.view.dom.querySelector('.fold-toggle')!;
    expect(chevron.getAttribute('aria-label')).toBe('Unfold section');
    expect(chevron.getAttribute('aria-expanded')).toBe('false');
  });

  it('keeps the fold on its heading through edits above and drops it with the heading', () => {
    const editor = editorWith(null, p('intro'), h(2, 'Goals'), p('one'));
    fold(editor, 'Goals');
    editor.commands.insertContentAt(0, p('new first'));
    expect(folded(editor)).toEqual([at(editor, 'Goals')]);
    expect(hiddenTexts(editor)).toEqual(['one']);
    const pos = at(editor, 'Goals');
    editor.view.dispatch(editor.state.tr.delete(pos, pos + editor.state.doc.nodeAt(pos)!.nodeSize));
    expect(folded(editor)).toEqual([]);
  });

  it('⌘. folds the section the caret is in, moving the caret to its heading, and unfolds from there', () => {
    const editor = editorWith(null, h(2, 'Goals'), p('one'), p('two'));
    editor.commands.setTextSelection(at(editor, 'two') + 2);
    expect(toggleFoldAtCaret(editor.state, editor.view.dispatch)).toBe(true);
    expect(hiddenTexts(editor)).toEqual(['one', 'two']);
    expect(editor.state.selection.$head.parent.textContent).toBe('Goals');
    toggleFoldAtCaret(editor.state, editor.view.dispatch);
    expect(hiddenTexts(editor)).toEqual([]);
  });

  it('⌘. does nothing above the first heading', () => {
    const editor = editorWith(null, p('intro'), h(2, 'Goals'), p('one'));
    editor.commands.setTextSelection(2);
    expect(toggleFoldAtCaret(editor.state, editor.view.dispatch)).toBe(false);
  });

  it('opens a fold when the caret lands inside it', () => {
    const editor = editorWith(null, h(2, 'Goals'), p('one'), h(2, 'Next'));
    fold(editor, 'Goals');
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, at(editor, 'one') + 1)));
    expect(folded(editor)).toEqual([]);
  });

  it('opens the fold around a position on request (a find match)', () => {
    const editor = editorWith(null, h(1, 'Plan'), h(2, 'Goals'), p('one'));
    fold(editor, 'Plan');
    fold(editor, 'Goals');
    const one = at(editor, 'one') + 1;
    expect(isHidden(editor.state, one)).toBe(true);
    revealPos(editor.view, one);
    expect(isHidden(editor.state, one)).toBe(false);
    expect(folded(editor)).toEqual([]);
  });

  it('Enter at the end of a folded heading opens it: the new line is the first of its section', () => {
    const editor = editorWith(null, h(2, 'Goals'), p('one'), h(2, 'Next'));
    fold(editor, 'Goals');
    editor.commands.setTextSelection(at(editor, 'Goals') + 1 + 'Goals'.length);
    // As a real key press (the keyboardShortcut command keeps only the steps, not the new caret).
    editor.view.someProp('handleKeyDown', (f) => f(editor.view, new KeyboardEvent('keydown', { key: 'Enter' })));
    editor.commands.insertContent('first');
    expect(editor.state.doc.child(1).textContent).toBe('first');
    expect(folded(editor)).toEqual([]);
  });
});

describe('remembered folds', () => {
  it('come back when the note opens again on this device, by the heading, not its place', () => {
    const first = editorWith('n1', h(2, 'Goals'), p('one'), h(2, 'Goals'), p('two'));
    let second = -1;
    first.state.doc.forEach((_node, offset, i) => { if (i === 2) second = offset; });
    toggleFold(first.state, second, first.view.dispatch);
    first.destroy();
    // Opened again, with a paragraph added above on another device.
    const again = editorWith('n1', p('added'), h(2, 'Goals'), p('one'), h(2, 'Goals'), p('two'));
    expect(hiddenTexts(again)).toEqual(['two']);
  });

  it('keep no heading words in storage and leave it when nothing is folded', () => {
    const editor = editorWith('n1', h(2, 'Secret plan'), p('one'));
    fold(editor, 'Secret plan');
    expect(localStorage.getItem('annoto-folds')).not.toContain('Secret');
    fold(editor, 'Secret plan');
    expect(JSON.parse(localStorage.getItem('annoto-folds')!)).toEqual({});
  });

  it('ignore damaged storage', () => {
    localStorage.setItem('annoto-folds', '{"n1": 5, "n2": ["x"]}');
    const editor = editorWith('n1', h(2, 'Goals'), p('one'));
    expect(loadFolds('n1', editor.state.doc)).toEqual({ folded: [], open: [] });
    localStorage.setItem('annoto-folds', 'not json');
    expect(loadFolds('n1', editor.state.doc)).toEqual({ folded: [], open: [] });
  });
});
