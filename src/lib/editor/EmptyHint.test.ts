// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { EditorState, Selection } from '@tiptap/pm/state';
import type { DecorationSet } from '@tiptap/pm/view';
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

  it.each([9, 13, 17])('stays the same as drawn from new after any edit: typing, splitting, lists, deleting, undo (random edits %i)', (start) => {
    const list = { type: 'taskList', content: [p(), p('Call Ada'), p()].map((line) => ({ type: 'taskItem', content: [line] })) };
    const blocks = [p('Focus'), p(), list, { type: 'toggle', content: [p(), p(), p('Inside')] }, p(), p('End'), p()];
    open(...blocks);
    let seed = start * 7919;
    const below = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const caret = () => editor.chain().setTextSelection(Selection.near(editor.state.doc.resolve(below(editor.state.doc.content.size))).from);
    const edits = [
      () => editor.commands.insertContentAt(below(editor.state.doc.content.size), 'x'),
      () => editor.commands.insertContentAt(below(editor.state.doc.content.size), blocks[below(blocks.length)]),
      () => caret().splitBlock().run(),
      () => caret().joinBackward().run(),
      () => caret().toggleTaskList().run(),
      () => {
        const [from, to] = [below(editor.state.doc.content.size), below(editor.state.doc.content.size)].sort((a, b) => a - b);
        editor.view.dispatch(editor.state.tr.deleteRange(from, Math.min(to, from + 12)));
      },
      () => editor.commands.setContent(editor.getJSON()),
      () => editor.commands.undo(),
    ];
    const plugin = editor.state.plugins.find((it) => (it as unknown as { key: string }).key.startsWith('emptyHint$'))!;
    const hintsOf = (state: EditorState) =>
      (plugin.getState(state) as DecorationSet).find().map(({ from, to, ...hint }) => ({ from, to, attrs: (hint as unknown as { type: { attrs: object } }).type.attrs }))
        .sort((a, b) => a.from - b.from);
    for (let i = 0; i < 600; i++) {
      edits[below(edits.length)]();
      expect(hintsOf(editor.state), `edit ${i}`).toEqual(hintsOf(EditorState.create({ doc: editor.state.doc, plugins: [plugin] })));
    }
  });

  it('is not there in a note that cannot be edited', () => {
    open(p());
    editor.setEditable(false);
    expect(hints()).toEqual([]);
  });
});
