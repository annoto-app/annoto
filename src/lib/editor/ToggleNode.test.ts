// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { Editor, getSchema } from '@tiptap/core';
import { DOMParser as PMDOMParser } from '@tiptap/pm/model';
import { richDocExtensions } from './extensions';
import { Folding, foldKey, isHidden, revealPos, toggleFoldAtCaret } from './folding';
import { fromEditorDoc, toEditorDoc } from './unknownContent';
import { SLASH_ITEMS } from './slashItems';
import type { ProseMirrorJSON } from '../../types/domain';

const text = (t: string) => ({ type: 'text', text: t });
const p = (t = '') => ({ type: 'paragraph', ...(t ? { content: [text(t)] } : {}) });
const h = (level: number, t: string) => ({ type: 'heading', attrs: { level }, content: [text(t)] });
const toggle = (...lines: object[]) => ({ type: 'toggle', content: lines });
const editorWith = (noteId: string | null, ...content: object[]) =>
  new Editor({ extensions: [...richDocExtensions('Type'), Folding.configure({ noteId })], content: { type: 'doc', content } });

/** The doc position of the textblock whose text is `t`. */
function at(editor: Editor, t: string): number {
  let found = -1;
  editor.state.doc.descendants((node, pos) => {
    if (found < 0 && node.isTextblock && node.textContent === t) found = pos;
    return found < 0;
  });
  return found;
}
const press = (editor: Editor, key: string) =>
  editor.view.someProp('handleKeyDown', (f) => f(editor.view, new KeyboardEvent('keydown', { key })));
const hiddenTexts = (editor: Editor) => [...editor.view.dom.querySelectorAll('.fold-hidden')].map((el) => el.textContent);
const chevron = (editor: Editor) => editor.view.dom.querySelector<HTMLButtonElement>('[data-toggle] .fold-toggle')!;

beforeEach(() => localStorage.clear());

describe('toggle', () => {
  it('starts closed: its first line shows, the lines under it do not', () => {
    const editor = editorWith(null, toggle(p('Why the move?'), p('Rent went up.'), p('And the train.')));
    expect(hiddenTexts(editor)).toEqual(['Rent went up.', 'And the train.']);
    expect(chevron(editor).getAttribute('aria-label')).toBe('Open toggle');
    expect(chevron(editor).getAttribute('aria-expanded')).toBe('false');
  });

  it('opens and closes from its chevron without changing the note', () => {
    const editor = editorWith(null, toggle(p('Why the move?'), p('Rent went up.')), p('after'));
    const before = editor.getJSON();
    chevron(editor).click();
    expect(hiddenTexts(editor)).toEqual([]);
    expect(editor.view.dom.querySelector('[data-toggle]')!.classList).toContain('is-open');
    expect(chevron(editor).getAttribute('aria-label')).toBe('Close toggle');
    chevron(editor).click();
    expect(hiddenTexts(editor)).toEqual(['Rent went up.']);
    expect(editor.getJSON()).toEqual(before);
  });

  it('Enter at the end of the first line opens it and starts the first line under it', () => {
    const editor = editorWith(null, toggle(p('Why the move?'), p('Rent went up.')));
    editor.commands.setTextSelection(at(editor, 'Why the move?') + 1 + 'Why the move?'.length);
    press(editor, 'Enter');
    editor.commands.insertContent('First');
    expect(editor.state.doc.child(0).child(1).textContent).toBe('First');
    expect(hiddenTexts(editor)).toEqual([]);
  });

  it('Enter on an empty last line leaves the toggle; on an empty middle line it adds a line', () => {
    const editor = editorWith(null, toggle(p('Q'), p('A'), p(), p('B')), p('after'));
    editor.commands.setTextSelection(at(editor, 'A') + 3 + 1); // the empty middle line
    press(editor, 'Enter');
    expect(editor.state.doc.child(0).childCount).toBe(5);
    expect(editor.state.doc.child(0).type.name).toBe('toggle');
    const last = editorWith(null, toggle(p('Q'), p('A'), p()), p('after'));
    last.commands.setTextSelection(last.state.doc.child(0).nodeSize - 2);
    press(last, 'Enter');
    expect(last.state.doc.child(0).childCount).toBe(2);
    expect(last.state.doc.child(1).type.name).toBe('paragraph');
    expect(last.state.selection.$head.parent).toBe(last.state.doc.child(1));
  });

  it('Backspace at the start of its first line turns its lines back into plain lines', () => {
    const editor = editorWith(null, p('before'), toggle(p('Q'), p('A')));
    editor.commands.setTextSelection(at(editor, 'Q') + 1);
    press(editor, 'Backspace');
    expect(editor.getJSON().content!.map((n) => n.type)).not.toContain('toggle');
    expect(editor.state.doc.textBetween(0, editor.state.doc.content.size, '|')).toMatch(/^before\|Q\|A/);
    expect(editor.state.selection.$head.parent.textContent).toBe('Q');
  });

  it('⌘. opens and closes the toggle the caret is in, even under a heading', () => {
    const editor = editorWith(null, h(2, 'FAQ'), toggle(p('Q'), p('A')));
    editor.commands.setTextSelection(at(editor, 'Q') + 1);
    toggleFoldAtCaret(editor.state, editor.view.dispatch);
    expect(hiddenTexts(editor)).toEqual([]);
    editor.commands.setTextSelection(at(editor, 'A') + 1);
    toggleFoldAtCaret(editor.state, editor.view.dispatch);
    expect(hiddenTexts(editor)).toEqual(['A']);
    expect(editor.state.selection.$head.parent.textContent).toBe('Q'); // out of what it hides
  });

  it('opens around a find match or a caret inside it, nested toggles too', () => {
    const editor = editorWith(null, toggle(p('Outer'), toggle(p('Inner'), p('deep'))));
    const deep = at(editor, 'deep') + 1;
    expect(isHidden(editor.state, deep)).toBe(true);
    revealPos(editor.view, deep);
    expect(isHidden(editor.state, deep)).toBe(false);
    expect(foldKey.getState(editor.state)!.open).toHaveLength(2);
  });

  it('opens when the caret lands in it (the outline jumping to a heading inside)', () => {
    const editor = editorWith(null, toggle(p('Details'), h(2, 'Costs'), p('Twelve people')));
    editor.commands.setTextSelection(at(editor, 'Costs') + 1);
    expect(hiddenTexts(editor)).toEqual([]);
  });

  it('an open toggle with nothing under its first line offers to write there', () => {
    const editor = editorWith(null, toggle(p('Q')));
    chevron(editor).click();
    const hint = editor.view.dom.querySelector<HTMLButtonElement>('.toggle-empty')!;
    expect(hint.textContent).toBe('Empty toggle. Click to write inside.');
    hint.click();
    editor.commands.insertContent('Answer');
    expect(editor.state.doc.child(0).child(1).textContent).toBe('Answer');
    expect(editor.view.dom.querySelector('.toggle-empty')).toBeNull();
  });

  it('this device remembers which toggles are open, per note', () => {
    const first = editorWith('n1', toggle(p('Q1'), p('A1')), toggle(p('Q2'), p('A2')));
    first.view.dom.querySelectorAll<HTMLButtonElement>('[data-toggle] .fold-toggle')[1].click();
    first.destroy();
    const again = editorWith('n1', p('added elsewhere'), toggle(p('Q1'), p('A1')), toggle(p('Q2'), p('A2')));
    expect(hiddenTexts(again)).toEqual(['A1']);
    expect(localStorage.getItem('annoto-folds')).not.toContain('Q2');
  });

  it('/toggle turns the line at the caret into a toggle', () => {
    const editor = editorWith(null, p('Why the move?'));
    editor.commands.setTextSelection(3);
    SLASH_ITEMS.find((i) => i.key === 'toggle')!.run(editor);
    expect(editor.state.doc.firstChild!.eq(editor.schema.nodeFromJSON(toggle(p('Why the move?'))))).toBe(true);
  });

  it("reads another app's <details>: its summary becomes the first line", () => {
    const schema = getSchema(richDocExtensions('Type'));
    const el = document.createElement('div');
    el.innerHTML = '<details><summary>Why <b>now</b>?</summary><p>Rent went up.</p><ul><li><p>And the train.</p></li></ul></details>';
    const json = PMDOMParser.fromSchema(schema).parse(el).toJSON() as ProseMirrorJSON;
    const t = json.content![0];
    expect(t.type).toBe('toggle');
    expect(t.content!.map((n) => n.type)).toEqual(['paragraph', 'paragraph', 'bulletList']);
    expect(t.content![0].content!.map((n) => n.text).join('')).toBe('Why now?');
  });

  it('copies and pastes inside Annoto as a toggle', () => {
    const editor = editorWith(null, toggle(p('Q'), p('A')));
    const html = editor.getHTML();
    expect(html).toContain('data-toggle');
    const el = document.createElement('div');
    el.innerHTML = html;
    expect(PMDOMParser.fromSchema(editor.schema).parse(el).firstChild!.eq(editor.state.doc.firstChild!)).toBe(true);
  });
});

describe('toggle in an older Annoto', () => {
  it('waits in a placeholder and comes back unchanged', () => {
    const older = getSchema(richDocExtensions('Type').filter((e) => e.name !== 'toggle'));
    const doc: ProseMirrorJSON = { type: 'doc', content: [p('before'), toggle(p('Q'), p('A')) as ProseMirrorJSON] };
    const forEditor = toEditorDoc(doc, older);
    expect(forEditor.content![1].type).toBe('unknownBlock');
    expect(fromEditorDoc(forEditor)).toEqual(doc);
  });
});
