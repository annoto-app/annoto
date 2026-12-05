// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { richDocExtensions } from '../editor/extensions';
import { dictationBlocks, insertDictation, spaced } from './insert';

const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const li = (text: string) => ({ type: 'listItem', content: [p(text)] });

let editor: Editor;
afterEach(() => editor?.destroy());

/** An editor holding `texts` as paragraphs, the caret at `at` (a doc position). */
function setup(texts: string[], at: number): Editor {
  editor = new Editor({ extensions: richDocExtensions('p'), content: { type: 'doc', content: texts.map(p) } });
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, at)));
  return editor;
}
/** The doc's blocks without node attrs (paragraph variants and the like). */
const blocks = () => JSON.parse(JSON.stringify(editor.getJSON().content, (k, v: unknown) => (k === 'attrs' ? undefined : v)));
const undo = () => editor.commands.undo();

describe('dictationBlocks', () => {
  it('makes one paragraph of a sentence', () => {
    expect(dictationBlocks('Ci vediamo alle 4.')).toEqual([p('Ci vediamo alle 4.')]);
  });

  it('turns "- " and "1. " lines into lists, other lines into paragraphs', () => {
    expect(dictationBlocks('I need to pack:\n- the passport\n- the keys\n\nThen:\n1. call Priya\n2) book the taxi')).toEqual([
      p('I need to pack:'),
      { type: 'bulletList', content: [li('the passport'), li('the keys')] },
      p('Then:'),
      { type: 'orderedList', content: [li('call Priya'), li('book the taxi')] },
    ]);
  });

  it('gives nothing for blank text', () => {
    expect(dictationBlocks('  \n ')).toEqual([]);
  });
});

describe('spaced', () => {
  it('adds a space only where the words would stick to the one before', () => {
    expect(spaced('Hello', 'world')).toBe(' world');
    expect(spaced('Hello ', 'world')).toBe('world');
    expect(spaced('', 'Hello')).toBe('Hello');
    expect(spaced('Hello', ', world')).toBe(', world');
  });
});

describe('insertDictation', () => {
  it('types a sentence at the caret, with the space it needs', () => {
    setup(['Note: done'], 6); // after "Note:"
    expect(insertDictation(editor, 'Ci vediamo alle 4.')).toBe(true);
    expect(blocks()).toEqual([p('Note: Ci vediamo alle 4. done')]);
  });

  it('keeps "<" and double spaces as said, not read as HTML', () => {
    setup([''], 1);
    insertDictation(editor, 'a <b> c');
    expect(editor.getText()).toBe('a <b> c');
  });

  it('puts a list in as blocks, the caret on a fresh line after it', () => {
    setup([''], 1);
    insertDictation(editor, 'Buy:\n- milk\n- eggs');
    expect(blocks()).toEqual([p('Buy:'), { type: 'bulletList', content: [li('milk'), li('eggs')] }, { type: 'paragraph' }]);
  });

  it('splits the paragraph around blocks put in mid-sentence', () => {
    setup(['Before after'], 7); // after "Before"
    insertDictation(editor, 'One.\nTwo.');
    expect(editor.getText({ blockSeparator: '|' })).toBe('Before|One.|Two.| after');
  });

  it('is undone in one step, leaving what was typed before it', () => {
    setup(['Typed'], 6);
    editor.commands.insertContent(' by hand');
    insertDictation(editor, 'Then dictated:\n- one\n- two');
    expect(editor.getText()).toContain('one');
    undo();
    expect(blocks()).toEqual([p('Typed by hand')]);
  });

  it('keeps typing after it out of its undo step', () => {
    setup([''], 1);
    insertDictation(editor, 'Dictated.');
    editor.commands.insertContent(' Typed.');
    undo();
    expect(editor.getText()).toBe('Dictated.');
  });

  it('refuses a closed editor, so the text can be kept elsewhere', () => {
    setup([''], 1);
    editor.destroy();
    expect(insertDictation(editor, 'Lost?')).toBe(false);
  });

  it('refuses a read-only editor', () => {
    setup([''], 1);
    editor.setEditable(false);
    expect(insertDictation(editor, 'No.')).toBe(false);
  });
});
