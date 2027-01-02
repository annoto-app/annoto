// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { Editor, getSchema } from '@tiptap/core';
import { DOMParser as PMDOMParser, DOMSerializer } from '@tiptap/pm/model';
import { richDocExtensions } from './extensions';
import { fromEditorDoc, toEditorDoc } from './unknownContent';
import { searchSlash, SLASH_ITEMS } from './slashItems';
import type { ProseMirrorJSON } from '../../types/domain';

const p = (t = '') => ({ type: 'paragraph', ...(t ? { content: [{ type: 'text', text: t }] } : {}) });
const quote = (callout: string | null, ...lines: object[]) => ({ type: 'blockquote', attrs: { callout }, content: lines });
const editorWith = (...content: object[]) => new Editor({ extensions: richDocExtensions('Type'), content: { type: 'doc', content } });
const box = (editor: Editor) => editor.view.dom.querySelector<HTMLElement>('blockquote')!;
const kindOf = (editor: Editor) => editor.state.doc.child(0).attrs.callout;
const slash = (query: string) => searchSlash(query, { templates: [], inTodo: false })[0];
const press = (editor: Editor, key: string) =>
  editor.view.someProp('handleKeyDown', (f) => f(editor.view, new KeyboardEvent('keydown', { key })));

describe('callout', () => {
  it('shows its kind by name and icon, and a plain quote stays a plain quote', () => {
    const editor = editorWith(quote('attention', p('Book by Friday.')), quote(null, p('A line from a book.')));
    const [callout, plain] = editor.view.dom.querySelectorAll('blockquote');
    expect(callout.dataset.callout).toBe('attention');
    expect(callout.getAttribute('role')).toBe('note');
    expect(callout.getAttribute('aria-label')).toBe('Attention');
    expect(callout.querySelector('button svg')).not.toBeNull();
    expect(callout.textContent).toBe('Book by Friday.');
    expect(plain.querySelector('button')).toBeNull();
    expect(plain.hasAttribute('role')).toBe(false);
  });

  it('its icon steps through the three kinds, and undo brings the first one back', () => {
    const editor = editorWith(quote('note', p('Tickets')));
    const seen = [kindOf(editor)];
    for (let i = 0; i < 3; i++) {
      box(editor).querySelector('button')!.click();
      seen.push(kindOf(editor));
      expect(box(editor).dataset.callout).toBe(kindOf(editor));
    }
    expect(seen).toEqual(['note', 'attention', 'confirm', 'note']);
    const other = editorWith(quote('attention', p('Tickets')));
    box(other).querySelector('button')!.click();
    other.commands.undo();
    expect(kindOf(other)).toBe('attention');
  });

  it('the icon does nothing where the note cannot be edited', () => {
    const editor = editorWith(quote('note', p('Tickets')));
    editor.setEditable(false);
    box(editor).querySelector('button')!.click();
    expect(kindOf(editor)).toBe('note');
  });

  it('/callout makes one of the line at the caret, and another kind changes it in place', () => {
    const editor = editorWith(p('Passport'));
    editor.commands.setTextSelection(3);
    slash('callout').run(editor);
    expect(kindOf(editor)).toBe('note');
    slash('attention').run(editor);
    expect(kindOf(editor)).toBe('attention');
    slash('to confirm').run(editor);
    expect(editor.getJSON().content![0]).toMatchObject(quote('confirm', p('Passport')));
  });

  it('is one row in the Block menu, its other kinds found by typing', () => {
    expect(SLASH_ITEMS.filter((i) => i.key.startsWith('callout')).map((i) => i.label)).toEqual(['Callout', 'Attention', 'To confirm']);
    for (const [word, label] of [['callout', 'Callout'], ['info', 'Callout'], ['warning', 'Attention'], ['alert', 'Attention'], ['question', 'To confirm']])
      expect(slash(word).label, word).toBe(label);
  });

  it('Enter on an empty last line leaves it, Backspace at its start makes it plain lines', () => {
    const editor = editorWith(quote('note', p('One'), p()));
    editor.commands.setTextSelection(editor.state.doc.child(0).nodeSize - 2);
    press(editor, 'Enter');
    expect(editor.state.doc.child(0).childCount).toBe(1);
    expect(editor.state.selection.$from.depth).toBe(1); // in a line of the page
    editor.commands.setTextSelection(2);
    press(editor, 'Backspace');
    expect(editor.state.doc.child(0).type.name).toBe('paragraph');
  });

  it('an empty one says what it is for, and says it again when its kind changes', () => {
    const editor = editorWith(quote('note', p()));
    const hint = () => box(editor).querySelector('p')!.dataset.placeholder;
    expect(hint()).toBe('Note');
    box(editor).querySelector('button')!.click();
    expect(hint()).toBe('Attention');
  });

  it('copied and pasted it keeps its kind; a kind it never heard of is a plain quote', () => {
    const schema = getSchema(richDocExtensions(''));
    const html = document.createElement('div');
    html.append(DOMSerializer.fromSchema(schema).serializeFragment(schema.nodeFromJSON({ type: 'doc', content: [quote('confirm', p('Hotel'))] }).content));
    expect(html.innerHTML).toBe('<blockquote data-callout="confirm"><p>Hotel</p></blockquote>');
    expect(PMDOMParser.fromSchema(schema).parse(html).child(0).attrs.callout).toBe('confirm');
    html.innerHTML = '<blockquote data-callout="sparkle"><p>Hotel</p></blockquote>';
    expect(PMDOMParser.fromSchema(schema).parse(html).child(0).attrs.callout).toBeNull();
  });

  it('a kind from a newer Annoto looks like a note and is saved as it came', () => {
    const editor = new Editor({ extensions: richDocExtensions('Type'), content: toEditorDoc({ type: 'doc', content: [quote('recipe', p('Flour'))] } as ProseMirrorJSON) });
    expect(box(editor).dataset.callout).toBe('note');
    expect(fromEditorDoc(editor.getJSON() as ProseMirrorJSON).content![0].attrs).toEqual({ callout: 'recipe' });
  });
});
