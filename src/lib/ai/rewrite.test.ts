// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import { richDocExtensions } from '../editor/extensions';
import type { ProseMirrorJSON } from '../../types/domain';
import { editorTarget } from '../dictation/targets';
import { rewriteReview, RewriteReviewMarks } from '../editor/rewriteReview';
import { applyRewrite, asTodos, rewriteMarkdown, selectedText } from './rewrite';

let editor: Editor;
const para = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
function setup(...texts: string[]) {
  editor = new Editor({ extensions: richDocExtensions('p'), content: { type: 'doc', content: texts.map(para) } });
}
afterEach(() => editor?.destroy());

describe('asTodos', () => {
  it('makes every line an open to-do, whatever list mark the model wrote', () => {
    expect(asTodos('- Milk\n* Eggs\n\n1. Bread\n- [x] Car\nCall Ines')).toBe('- [ ] Milk\n- [ ] Eggs\n- [ ] Bread\n- [ ] Car\n- [ ] Call Ines');
  });
});

describe('rewriteMarkdown', () => {
  it('gives every line a paragraph of its own, and keeps list items and table rows together', () => {
    expect(rewriteMarkdown('One.\nTwo.\n- a\n- b\nThree.')).toBe('One.\n\nTwo.\n\n- a\n- b\n\nThree.');
    expect(rewriteMarkdown('| a | b |\n| - | - |\n| 1 | 2 |')).toBe('| a | b |\n| - | - |\n| 1 | 2 |');
  });
});

describe('applyRewrite', () => {
  it('replaces the selection inside its paragraph, selects the new text, and one undo takes it back', () => {
    setup('we need milk now');
    editor.commands.setTextSelection({ from: 9, to: 13 }); // "milk"
    const selected = selectedText(editor);
    expect(selected.text).toBe('milk');
    expect(applyRewrite(editor, selected, '**fresh** milk')).toBe(true);
    expect(editor.getText()).toBe('we need fresh milk now');
    expect((editor.getJSON() as ProseMirrorJSON).content?.[0]?.content?.find((t) => t.text === 'fresh')?.marks?.map((m) => m.type)).toEqual(['bold']);
    const { from, to } = editor.state.selection;
    expect(editor.state.doc.textBetween(from, to)).toBe('fresh milk');
    editor.commands.undo();
    expect(editor.getText()).toBe('we need milk now');
  });

  it('keeps the answer’s lines as paragraphs', () => {
    setup('First one.', 'Second one.');
    editor.commands.setTextSelection({ from: 1, to: editor.state.doc.content.size - 1 });
    expect(applyRewrite(editor, selectedText(editor), 'First.\nSecond.')).toBe(true);
    expect((editor.getJSON() as ProseMirrorJSON).content?.map((n) => [n.type, n.content?.[0]?.text])).toEqual([['paragraph', 'First.'], ['paragraph', 'Second.']]);
  });

  it('turns the list that came back into to-dos', () => {
    setup('milk, eggs and bread');
    editor.commands.setTextSelection({ from: 1, to: editor.state.doc.content.size - 1 });
    expect(applyRewrite(editor, selectedText(editor), '- Milk\n- Eggs\n- Bread', true)).toBe(true);
    const list = (editor.getJSON() as ProseMirrorJSON).content?.find((n) => n.type === 'taskList');
    expect(list?.content?.map((i) => i.content?.[0]?.content?.[0]?.text)).toEqual(['Milk', 'Eggs', 'Bread']);
  });

  it('sends links to objects as [[Title]], and the ones kept come back as the same links', () => {
    const maya = { type: 'wikilink', attrs: { targetId: 'p1', label: 'Maya Chen' } };
    editor = new Editor({ extensions: richDocExtensions('p'), content: { type: 'doc', content: [{ type: 'paragraph', content: [maya, { type: 'text', text: ' collects ideas until the end of the month.' }] }] } });
    editor.commands.setTextSelection({ from: 1, to: editor.state.doc.content.size - 1 });
    const selected = selectedText(editor);
    expect(selected.text).toBe('[[Maya Chen]] collects ideas until the end of the month.');
    expect(applyRewrite(editor, selected, '[[Maya Chen]] gathers ideas by month end, with [[Sam Lee]].')).toBe(true);
    const inline = (editor.getJSON() as ProseMirrorJSON).content?.[0]?.content ?? [];
    expect(inline[0]).toMatchObject(maya);
    expect(inline.slice(1).map((n) => n.text).join('')).toBe(' gathers ideas by month end, with [[Sam Lee]].');
  });

  it('keeps a to-do’s date pill through the rewrite', () => {
    editor = new Editor({ extensions: richDocExtensions('p'), content: { type: 'doc', content: [{ type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: false }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'cal Ines ' }, { type: 'dueDate', attrs: { date: '2026-12-10' } }] }] }] }] } });
    const text = editor.state.doc.textContent;
    expect(text).toBe('cal Ines ');
    editor.commands.setTextSelection({ from: 3, to: editor.state.doc.content.size - 3 });
    const selected = selectedText(editor);
    expect(selected.text).toBe('cal Ines 📅 2026-12-10');
    expect(applyRewrite(editor, selected, 'Call Ines 📅 2026-12-10')).toBe(true);
    const json = JSON.stringify(editor.getJSON());
    expect(json).toContain('"text":"Call Ines "');
    expect(json).toContain('"date":"2026-12-10"');
  });

  it('replaces nothing when the text changed while the model wrote', () => {
    setup('we need milk now');
    editor.commands.setTextSelection({ from: 9, to: 13 });
    const selected = selectedText(editor);
    editor.commands.insertContentAt(9, 'oat ');
    expect(applyRewrite(editor, selected, 'water')).toBe(false);
    expect(editor.getText()).toBe('we need oat milk now');
  });

  it('replaces nothing with an empty answer', () => {
    setup('we need milk now');
    editor.commands.setTextSelection({ from: 9, to: 13 });
    expect(applyRewrite(editor, selectedText(editor), '  \n ')).toBe(false);
    expect(editor.getText()).toBe('we need milk now');
  });
});

describe('applyRewrite in a note, which shows what changed', () => {
  const marks = () => [...editor.view.dom.querySelectorAll('.rewrite-ins, .rewrite-del')].map((el) => `${el.className === 'rewrite-ins' ? '+' : '-'}${el.textContent}`);
  /** The whole text rewritten as `answer`. */
  function rewriteAll(answer: string, ...texts: string[]) {
    editor = new Editor({ extensions: [...richDocExtensions('p'), RewriteReviewMarks], content: { type: 'doc', content: texts.map(para) } });
    editor.commands.setTextSelection({ from: 1, to: editor.state.doc.content.size - 1 });
    expect(applyRewrite(editor, selectedText(editor), answer)).toBe(true);
  }

  it('marks the words that came and went, names a fact left out, and puts the caret after the text', () => {
    rewriteAll('Take two tablets a day.', 'Take two tablets of 250 mg a day.');
    expect(marks()).toEqual(['-of 250 mg']);
    expect(rewriteReview(editor.state)).toMatchObject({ leftOut: ['250 mg'], added: [], unchanged: false });
    expect(editor.state.selection.empty).toBe(true);
    expect(editor.state.selection.from).toBe(editor.state.doc.content.size - 1);
    expect(editor.getText()).toBe('Take two tablets a day.'); // the struck words are not in the note
  });

  it('marks each word where it is, across paragraphs and beside a link', () => {
    const maya = { type: 'wikilink', attrs: { targetId: 'p1', label: 'Maya Chen' } };
    editor = new Editor({ extensions: [...richDocExtensions('p'), RewriteReviewMarks], content: { type: 'doc', content: [para('The venue is booked.'), { type: 'paragraph', content: [maya, { type: 'text', text: ' collects ideas until Friday.' }] }] } });
    editor.commands.setTextSelection({ from: 1, to: editor.state.doc.content.size - 1 });
    applyRewrite(editor, selectedText(editor), 'The venue is booked.\n[[Maya Chen]] gathers ideas until Friday.');
    expect(marks()).toEqual(['-collects', '+gathers']);
  });

  it('marks no words in a text too different to compare, and still names the numbers', () => {
    rewriteAll('Sono 340 clienti.', 'We write to the 340 beta customers on 12 January, with a 15% discount.');
    expect(marks()).toEqual([]);
    expect(rewriteReview(editor.state)?.leftOut).toEqual(['15%']);
  });

  it('says when there was nothing to change', () => {
    rewriteAll('All good here.', 'All good here.');
    expect(rewriteReview(editor.state)).toMatchObject({ unchanged: true, leftOut: [], added: [] });
  });

  it('ends when the person writes on, moves the caret, undoes it, or presses Esc; one undo takes the rewrite back', () => {
    const ends: [string, () => unknown, string][] = [
      ['typing', () => editor.commands.insertContent(' More.'), 'Take two a day. More.'],
      ['the caret', () => editor.commands.setTextSelection(1), 'Take two a day.'],
      ['undo', () => editor.commands.undo(), 'Take two tablets a day.'],
      ['Esc', () => editor.view.someProp('handleKeyDown', (f) => f(editor.view, new KeyboardEvent('keydown', { key: 'Escape' }))), 'Take two a day.'],
    ];
    for (const [what, act, text] of ends) {
      rewriteAll('Take two a day.', 'Take two tablets a day.');
      expect(rewriteReview(editor.state), what).not.toBeNull();
      act();
      expect(rewriteReview(editor.state), what).toBeNull();
      expect(editor.getText(), what).toBe(text);
      expect(marks(), what).toEqual([]);
      editor.destroy();
    }
  });

  it('counts as selected for an edit by voice, so another change can be said right away', () => {
    rewriteAll('Take two a day.', 'Take two tablets a day.');
    const target = editorTarget(editor)!;
    expect(target.selection).toBe('Take two a day.');
    expect(target.insert('Take 2 a day.')).toBe(true);
    expect(editor.getText()).toBe('Take 2 a day.');
  });
});
