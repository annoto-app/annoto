// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';
import { richDocExtensions } from './extensions';
import { NodeSelection } from '@tiptap/pm/state';
import { topBlockAt, moveBlock, duplicateBlock, deleteBlock, selectBlock, activeBlock } from './blockOps';

let editor: Editor;
const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
function setup(...texts: string[]) {
  editor = new Editor({ extensions: richDocExtensions('p'), content: { type: 'doc', content: texts.map(p) } });
  return editor;
}
const texts = () => editor.state.doc.content.content.map((n) => n.textContent);
/** Position of the n-th top-level block. */
const posOf = (n: number) => { let pos = 0; for (let i = 0; i < n; i++) pos += editor.state.doc.child(i).nodeSize; return pos; };
const run = (cmd: (s: Editor['state'], pos: number, d: Editor['view']['dispatch']) => boolean, pos: number) =>
  cmd(editor.state, pos, (tr) => editor.view.dispatch(tr));
afterEach(() => editor?.destroy());

describe('blockOps', () => {
  it('resolves any position to its top-level block', () => {
    setup('one', 'two');
    expect(topBlockAt(editor.state.doc, posOf(1) + 2)).toEqual({ pos: posOf(1), node: editor.state.doc.child(1) });
    expect(topBlockAt(editor.state.doc, posOf(1))?.pos).toBe(posOf(1));
  });

  it('moves a block up and down, and refuses past the edges', () => {
    setup('a', 'b', 'c');
    expect(run((s, pos, d) => moveBlock(s, pos, 1, d), posOf(0))).toBe(true);
    expect(texts()).toEqual(['b', 'a', 'c']);
    expect(run((s, pos, d) => moveBlock(s, pos, -1, d), posOf(2))).toBe(true);
    expect(texts()).toEqual(['b', 'c', 'a']);
    expect(moveBlock(editor.state, posOf(0), -1)).toBe(false);
    expect(moveBlock(editor.state, posOf(2), 1)).toBe(false);
  });

  it('keeps the caret inside the moved block', () => {
    setup('a', 'bb');
    editor.commands.setTextSelection(posOf(1) + 2);
    run((s, pos, d) => moveBlock(s, pos, -1, d), posOf(1));
    expect(editor.state.selection.$from.parent.textContent).toBe('bb');
  });

  it('selects the whole block at the caret, and keeps it selected while moving', () => {
    setup('a', 'bb');
    editor.commands.setTextSelection(posOf(1) + 1);
    expect(run((s, pos, d) => selectBlock(s, pos, d), editor.state.selection.from)).toBe(true);
    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
    expect(editor.state.selection.from).toBe(posOf(1));
    run((s, pos, d) => moveBlock(s, pos, -1, d), editor.state.selection.from);
    expect(texts()).toEqual(['bb', 'a']);
    expect(editor.state.selection).toBeInstanceOf(NodeSelection);
    expect((editor.state.selection as NodeSelection).node.textContent).toBe('bb');
  });

  it('Esc toggles block mode in place, even on a block without text (never walks upward)', () => {
    editor = new Editor({ extensions: richDocExtensions('p'), content: { type: 'doc', content: [p('a'), { type: 'horizontalRule' }, p('b')] } });
    const esc = () => editor.view.someProp('handleKeyDown', (f) => f(editor.view, new KeyboardEvent('keydown', { key: 'Escape' })));
    const hr = posOf(1);
    // Clicking a card node-selects it, but that is not block mode.
    editor.commands.setNodeSelection(hr);
    expect(activeBlock(editor)).toBeNull();
    esc();
    expect(activeBlock(editor)?.pos).toBe(hr);
    // Esc on a block with no text: block mode ends, the block stays put.
    esc();
    expect(editor.state.selection.from).toBe(hr);
    expect(activeBlock(editor)).toBeNull();
    // Esc again brings the same block back — not the one above.
    esc();
    expect(activeBlock(editor)?.pos).toBe(hr);
    // On a text block, the second Esc drops to a caret inside that same block.
    editor.commands.setTextSelection(posOf(2) + 1);
    esc();
    expect(activeBlock(editor)?.pos).toBe(posOf(2));
    esc();
    expect(activeBlock(editor)).toBeNull();
    expect(editor.state.selection.$from.parent.textContent).toBe('b');
  });

  it('block mode follows the block while it moves, and ends on any other selection', () => {
    setup('a', 'b');
    editor.commands.setTextSelection(posOf(1) + 1);
    editor.view.someProp('handleKeyDown', (f) => f(editor.view, new KeyboardEvent('keydown', { key: 'Escape' })));
    run((s, pos, d) => moveBlock(s, pos, -1, d), editor.state.selection.from);
    expect(activeBlock(editor)?.node.textContent).toBe('b');
    editor.commands.setTextSelection(1);
    expect(activeBlock(editor)).toBeNull();
  });

  it('duplicates a block right below itself', () => {
    setup('a', 'b');
    run(duplicateBlock, posOf(0));
    expect(texts()).toEqual(['a', 'a', 'b']);
  });

  it('deletes a block, leaving an empty paragraph when it was the only one', () => {
    setup('a', 'b');
    run(deleteBlock, posOf(0));
    expect(texts()).toEqual(['b']);
    run(deleteBlock, posOf(0));
    expect(editor.state.doc.childCount).toBe(1);
    expect(editor.state.doc.child(0).type.name).toBe('paragraph');
    expect(texts()).toEqual(['']);
  });
});

describe('clicks around cards', () => {
  const card = (type: string) => ({ type, attrs: { attachmentId: 'a' } });
  function mk(content: unknown[]) {
    editor = new Editor({ extensions: richDocExtensions('p'), content: { type: 'doc', content } as never });
    return editor;
  }
  const clickOn = (pos: number, target: EventTarget) =>
    editor.view.someProp('handleClickOn', (f) => f(editor.view, pos + 1, editor.state.doc.nodeAt(pos)!, pos, { target } as unknown as MouseEvent, true));
  const clickGap = (pos: number) =>
    editor.view.someProp('handleClick', (f) => f(editor.view, pos, { target: editor.view.dom } as unknown as MouseEvent));

  it('a click on a card puts it in block mode; a click on one of its controls does not', () => {
    mk([p('a'), card('audioNote'), p('b')]);
    const pos = posOf(1);
    const cardDom = editor.view.nodeDOM(pos) as HTMLElement;
    const button = cardDom.appendChild(document.createElement('button'));
    expect(clickOn(pos, button)).toBe(true); // handled: the control acts, selection untouched
    const cell = cardDom.appendChild(document.createElement('div')); // a table's cell is one of its controls
    cell.setAttribute('role', 'grid');
    expect(clickOn(pos, cell)).toBe(true);
    expect(activeBlock(editor)).toBeNull();
    expect(clickOn(pos, cardDom)).toBe(true);
    expect(activeBlock(editor)?.pos).toBe(pos);
  });

  it('a click in the gap between two cards opens an empty paragraph there', () => {
    mk([p('a'), card('image'), card('audioNote'), p('b')]);
    const gap = posOf(2);
    expect(clickGap(gap)).toBe(true);
    expect(editor.getJSON().content!.map((n) => n.type)).toEqual(['paragraph', 'image', 'paragraph', 'audioNote', 'paragraph']);
    expect(editor.state.selection.$from.parent.type.name).toBe('paragraph');
    expect(editor.state.selection.from).toBe(gap + 1);
  });

  it('leaves clicks next to text to the editor', () => {
    mk([p('a'), card('image'), p('b')]);
    expect(clickGap(posOf(1))).toBeFalsy(); // right after paragraph "a"
  });
});
