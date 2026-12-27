// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/react';
import { richDocExtensions } from './extensions';

let editor: Editor;
afterEach(() => editor.destroy());

const p = (text?: string) => ({ type: 'paragraph', ...(text ? { content: [{ type: 'text', text }] } : {}) });
const open = (...content: object[]) => {
  editor = new Editor({ extensions: richDocExtensions('Write here'), content: { type: 'doc', content } });
};
const hints = () => [...editor.view.dom.querySelectorAll<HTMLElement>('p.is-empty')].map((el) => el.dataset.placeholder);
/** The hint of an empty note: app.css shows it on the first line only. */
const noteHint = () => editor.view.dom.querySelector<HTMLElement>('p.is-editor-empty:first-child')?.dataset.placeholder;

describe('the hint of an empty line', () => {
  it('shows on an empty note, goes with the first letter and comes back when the note is emptied', () => {
    open(p());
    expect(noteHint()).toBe('Write here');
    editor.commands.insertContent('Hello');
    expect(noteHint()).toBeUndefined();
    editor.chain().selectAll().deleteSelection().run();
    expect(noteHint()).toBe('Write here');
  });

  it('is its own for every empty to-do and for the first line of a toggle', () => {
    const todo = (text?: string) => ({ type: 'taskItem', attrs: { checked: false }, content: [p(text)] });
    open(p('Focus'), { type: 'taskList', content: [todo(), todo('Call Ada'), todo()] }, { type: 'toggle', content: [p(), p()] }, p('End'));
    expect(hints()).toEqual(['To-do', 'To-do', 'Toggle', 'Write here']);
    expect(noteHint()).toBeUndefined();
  });

  it('follows an edit that makes the note longer', () => {
    open(p('Focus'));
    editor.commands.insertContentAt(editor.state.doc.content.size, [p('More'), { type: 'taskList', content: [{ type: 'taskItem', content: [p()] }] }]);
    expect(hints()).toContain('To-do');
  });

  it('is not there in a note that cannot be edited', () => {
    open(p());
    editor.setEditable(false);
    expect(hints()).toEqual([]);
  });
});
