// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest';
import { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { richDocExtensions } from '../editor/extensions';
import type { ProseMirrorJSON } from '../../types/domain';
import { editorTarget, fieldTarget, focusedTarget, inboxEntry, inboxTarget, oneLine } from './targets';

const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });

let editor: Editor | undefined;
afterEach(() => { editor?.destroy(); editor = undefined; document.body.innerHTML = ''; });

describe('oneLine', () => {
  it('runs list items on after the colon, for a one-line field', () => {
    expect(oneLine('Buy:\n- milk\n- eggs\n- bread')).toBe('Buy: milk, eggs, bread');
    expect(oneLine('First line\nSecond line')).toBe('First line, Second line');
    expect(oneLine('Just this.')).toBe('Just this.');
  });
});

describe('inboxEntry', () => {
  it('a short sentence is the title, with no page', () => {
    expect(inboxEntry('Call the plumber about the leak.')).toEqual({ title: 'Call the plumber about the leak.', page: null });
  });

  it('a list keeps its intro as title and the items as the page', () => {
    const { title, page } = inboxEntry('For the trip:\n- sunscreen\n- a hat');
    expect(title).toBe('For the trip:');
    expect(page?.content?.[0]?.type).toBe('bulletList');
  });

  it('a long text gets a cut title and goes whole into the page', () => {
    const long = 'We agreed with the supplier that the next delivery moves to the second week of March because of the strike';
    const { title, page } = inboxEntry(long);
    expect(title.endsWith('…') && title.length <= 81).toBe(true);
    expect(page).toEqual({ type: 'doc', content: [p(long)] });
  });
});

describe('inboxTarget', () => {
  it('captures to the Inbox and says so; a failed capture is not a success', async () => {
    const capture = vi.fn(async () => {});
    const target = inboxTarget(capture);
    expect(target.doneNotice).toBe('Added to the Inbox.');
    await expect(target.insert('Buy milk.')).resolves.toBe(true);
    expect(capture).toHaveBeenCalledWith('Buy milk.', null);
    await expect(inboxTarget(async () => { throw new Error('db'); }).insert('x')).resolves.toBe(false);
  });
});

describe('fieldTarget', () => {
  function field(tag: 'input' | 'textarea', value: string, start: number, end = start) {
    const el = document.createElement(tag);
    el.value = value;
    document.body.append(el);
    el.focus();
    el.setSelectionRange(start, end);
    return el;
  }

  it('types at the caret with a space, and React hears an input event', () => {
    const el = field('input', 'Buy milk', 8);
    const heard = vi.fn();
    el.addEventListener('input', heard);
    const target = fieldTarget(el)!;
    expect(target).toMatchObject({ before: 'Buy milk', selection: '' });
    expect(target.insert('and eggs:\n- six\n- fresh')).toBe(true);
    expect(el.value).toBe('Buy milk and eggs: six, fresh');
    expect(heard).toHaveBeenCalled();
  });

  it('a textarea keeps the lines; a selection is replaced', () => {
    const el = field('textarea', 'see you at 3 ok', 11, 12);
    const target = fieldTarget(el)!;
    expect(target.selection).toBe('3');
    target.insert('4');
    expect(el.value).toBe('see you at 4 ok');
  });

  it('a field gone or read-only takes nothing', () => {
    const el = field('input', '', 0);
    const target = fieldTarget(el)!;
    el.remove();
    expect(target.insert('lost?')).toBe(false);
    const ro = field('input', 'x', 1);
    ro.readOnly = true;
    expect(fieldTarget(ro)).toBeUndefined();
  });

  it('focusedTarget finds the field with the caret, and nothing elsewhere', () => {
    field('textarea', 'abc', 3);
    expect(focusedTarget()?.before).toBe('abc');
    const box = document.createElement('input');
    box.type = 'checkbox';
    document.body.append(box);
    box.focus();
    expect(focusedTarget()).toBeUndefined();
  });
});

describe('editorTarget', () => {
  it('sees the paragraph so far and the selection, and an edit replaces what was selected', () => {
    editor = new Editor({ extensions: richDocExtensions('p'), content: { type: 'doc', content: [p('Meet at 3 today')] } });
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, 9, 10)));
    const target = editorTarget(editor)!;
    expect(target).toMatchObject({ before: 'Meet at ', selection: '3' });
    // The caret moved while listening: the edit still lands on the "3".
    editor.commands.setTextSelection(1);
    expect(target.insert('4')).toBe(true);
    expect(editor.getText()).toBe('Meet at 4 today');
  });

  it('sends a link to an object in the selection as [[Title]], and the edit keeps it as the same link', () => {
    const maya = { type: 'wikilink', attrs: { targetId: 'p1', label: 'Maya Chen' } };
    editor = new Editor({ extensions: richDocExtensions('p'), content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'ask ' }, maya, { type: 'text', text: ' about it' }] }] } });
    editor.commands.setTextSelection({ from: 1, to: editor.state.doc.content.size - 1 });
    const target = editorTarget(editor)!;
    expect(target.selection).toBe('ask [[Maya Chen]] about it');
    expect(target.insert('Ask [[Maya Chen]] about the budget.')).toBe(true);
    const inline = (editor.getJSON() as ProseMirrorJSON).content?.[0]?.content ?? [];
    expect(inline.map((n) => n.text ?? n.attrs?.label)).toEqual(['Ask ', 'Maya Chen', ' about the budget.']);
    expect(inline[1]).toMatchObject(maya);
  });

  it('an edit whose selected text changed while listening replaces nothing', () => {
    editor = new Editor({ extensions: richDocExtensions('p'), content: { type: 'doc', content: [p('Meet at 3 today')] } });
    editor.commands.setTextSelection({ from: 9, to: 10 });
    const target = editorTarget(editor)!;
    editor.commands.insertContentAt({ from: 9, to: 10 }, '5');
    expect(target.insert('4')).toBe(false);
    expect(editor.getText()).toBe('Meet at 5 today');
  });

  it('a read-only editor is no place to dictate', () => {
    editor = new Editor({ extensions: richDocExtensions('p'), content: { type: 'doc', content: [p('x')] }, editable: false });
    expect(editorTarget(editor)).toBeUndefined();
  });
});
