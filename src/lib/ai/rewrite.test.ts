// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import { richDocExtensions } from '../editor/extensions';
import type { ProseMirrorJSON } from '../../types/domain';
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
