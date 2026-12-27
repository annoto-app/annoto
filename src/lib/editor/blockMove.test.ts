// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';
import { richDocExtensions } from './extensions';
import { Folding, foldKey, toggleFold } from './folding';
import { blockPositions, dropGaps, moveBlockTo } from './blockMove';

type Json = Record<string, unknown>;
const p = (text: string): Json => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const h = (text: string): Json => ({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text }] });
const item = (text: string, ...more: Json[]): Json => ({ type: 'listItem', content: [p(text), ...more] });
const todo = (id: string, ...more: Json[]): Json => ({ type: 'taskItem', attrs: { id, state: 'open', checked: false }, content: [p(id), ...more] });
const ul = (...content: Json[]): Json => ({ type: 'bulletList', content });
const ol = (...content: Json[]): Json => ({ type: 'orderedList', content });
const todos = (...content: Json[]): Json => ({ type: 'taskList', content });
const toggle = (...content: Json[]): Json => ({ type: 'toggle', content });
const table = (text: string): Json => ({ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p(text)] }] }] });

let editor: Editor;
function setup(...content: Json[]) {
  editor = new Editor({ extensions: [...richDocExtensions('p'), Folding], content: { type: 'doc', content } as never });
  editor.view.dispatch(editor.state.tr); // the editor adds its own last line at the first transaction
  return editor;
}
afterEach(() => editor?.destroy());

/** An outline of the doc: `type:text` per block, children in brackets. */
function outline(node = editor.state.doc): string {
  const parts: string[] = [];
  node.forEach((n) => {
    if (n.type.name === 'paragraph' && n.content.size === 0) return; // the editor's own last line
    if (n.isTextblock) parts.push(n.textContent);
    else if (n.isAtom) parts.push(n.type.name);
    else parts.push(`${n.type.name}[${outline(n)}]`);
  });
  return parts.join(' ');
}
/** The position of the block whose own first words are `text` (or of the n-th atom of that type name). */
function at(text: string): number {
  const { doc } = editor.state;
  const found = blockPositions(doc).findLast((pos) => {
    const n = doc.nodeAt(pos)!;
    return n.type.name === text || (n.isTextblock ? n.textContent : n.firstChild?.textContent) === text;
  });
  if (found === undefined) throw new Error(`no block ${text}`);
  return found;
}
const after = (text: string) => at(text) + editor.state.doc.nodeAt(at(text))!.nodeSize;
const move = (from: string, to: number) => moveBlockTo(editor.state, at(from), to, (tr) => editor.view.dispatch(tr));
const offers = (from: string) => dropGaps(editor.state.doc, at(from)).map((g) => g.at);

describe('moveBlockTo', () => {
  it('moves a top-level block, keeping marks and attributes, in one undo step', () => {
    setup(p('a'), { type: 'paragraph', content: [{ type: 'text', text: 'b', marks: [{ type: 'bold' }] }] }, { type: 'codeBlock', attrs: { language: 'js' }, content: [{ type: 'text', text: 'c' }] });
    const before = editor.getJSON();
    const code = editor.state.doc.child(2);
    expect(move('c', at('a'))).toBe(true);
    expect(outline()).toBe('c a b');
    expect(editor.state.doc.child(0).eq(code)).toBe(true);
    expect(editor.state.doc.child(2).firstChild!.marks[0].type.name).toBe('bold');
    editor.commands.undo();
    expect(editor.getJSON()).toEqual(before);
  });

  it('is its own undo step, apart from the typing just before and just after', () => {
    setup(p('a'), p('b'));
    editor.commands.insertContentAt(2, '1');
    move('b', 0);
    editor.commands.insertContentAt(2, '2');
    editor.commands.undo();
    expect(outline()).toBe('b a1');
    editor.commands.undo();
    expect(outline()).toBe('a1 b');
  });

  it.each([0, 1])('changes nothing on its own place (%i)', (side) => {
    setup(p('a'), p('b'), p('c'));
    let sent = 0;
    const to = side ? after('b') : at('b');
    expect(moveBlockTo(editor.state, at('b'), to, () => { sent++; })).toBe(false);
    expect(sent).toBe(0);
  });

  it('moves a list item with its children, ids kept', () => {
    setup(todos(todo('one', todos(todo('child'))), todo('two')));
    expect(move('one', after('two'))).toBe(true);
    expect(outline()).toBe('taskList[taskItem[two] taskItem[one taskList[taskItem[child]]]]');
    const ids: unknown[] = [];
    editor.state.doc.descendants((n) => { if (n.type.name === 'taskItem') ids.push(n.attrs.id); });
    expect(ids).toEqual(['two', 'one', 'child']);
  });

  it('nests and un-nests items between existing levels, dropping the emptied list', () => {
    setup(ul(item('a', ul(item('x'))), item('b')));
    move('x', after('b'));
    expect(outline()).toBe('bulletList[listItem[a] listItem[b] listItem[x]]');
  });

  it('carries an item out of its list into a new list of the same kind', () => {
    setup(todos(todo('one'), todo('two')), h('Later'), p('end'));
    move('two', after('Later'));
    expect(outline()).toBe('taskList[taskItem[one]] Later taskList[taskItem[two]] end');
  });

  it('removes the list its last item left', () => {
    setup(p('a'), ul(item('only')), p('b'));
    move('only', after('b'));
    expect(outline()).toBe('a b bulletList[listItem[only]]');
  });

  it('a sole item next to its own list changes nothing', () => {
    setup(p('a'), ul(item('only')), p('b'));
    expect(move('only', after('a'))).toBe(false);
    expect(move('only', at('b'))).toBe(false);
  });

  it('a block dropped where it is stays, also alone in its list', () => {
    setup(p('a'), ul(item('only')), p('b'));
    const same = editor.state.doc;
    expect(move('only', at('only'))).toBe(false);
    expect(move('only', after('only'))).toBe(false);
    expect(move('a', at('a'))).toBe(false);
    expect(editor.state.doc.eq(same)).toBe(true);
  });

  it('moves list items between bulleted and numbered lists', () => {
    setup(ul(item('a'), item('b')), p('mid'), ol(item('n')));
    move('a', after('n'));
    expect(outline()).toBe('bulletList[listItem[b]] mid orderedList[listItem[n] listItem[a]]');
  });

  it('moves a heading alone', () => {
    setup(h('Title'), p('under'), p('other'));
    move('Title', after('other'));
    expect(outline()).toBe('under other Title');
  });

  it('moves a table, a card and a meeting recording whole', () => {
    setup(p('a'), table('cell'), { type: 'tracker', attrs: { name: 'Water', value: 3 } }, { type: 'meetingRecording', attrs: { recordingId: 'r1' }, content: [p('said')] });
    const nodes = [1, 2, 3].map((i) => editor.state.doc.child(i));
    for (const name of ['meetingRecording', 'tracker', 'table']) expect(move(name, 0)).toBe(true);
    nodes.forEach((n, i) => expect(editor.state.doc.child(i).eq(n)).toBe(true));
  });

  it('moves a block into and out of a toggle', () => {
    setup(toggle(p('T'), p('in')), p('out'));
    move('out', after('in'));
    expect(outline()).toBe('toggle[T in out]');
    move('in', 0);
    expect(outline()).toBe('in toggle[T out]');
  });

  it('keeps an open toggle open', () => {
    setup(toggle(p('T'), p('in')), p('out'));
    toggleFold(editor.state, 0, editor.view.dispatch);
    move('T', editor.state.doc.content.size);
    expect(foldKey.getState(editor.state)!.open).toEqual([at('T')]);
  });

  it('keeps the caret in the block it was in, and puts it in the moved block otherwise', () => {
    setup(p('abc'), p('def'));
    editor.commands.setTextSelection(2);
    move('abc', editor.state.doc.content.size);
    expect([editor.state.selection.$from.parent.textContent, editor.state.selection.$from.parentOffset]).toEqual(['abc', 1]);
    move('def', editor.state.doc.content.size);
    expect([editor.state.selection.$from.parent.textContent, editor.state.selection.$from.parentOffset]).toEqual(['def', 3]);
  });

  it('selects a moved block that has no text', () => {
    setup(p('a'), { type: 'horizontalRule' });
    move('horizontalRule', 0);
    expect((editor.state.selection as NodeSelection).node.type.name).toBe('horizontalRule');
  });
});

describe('dropGaps', () => {
  it('never offers a place inside the dragged block, or one that breaks the document', () => {
    setup(toggle(p('T'), p('in')), ul(item('a')), table('cell'));
    const { doc } = editor.state;
    const end = after('T');
    for (const pos of offers('T')) expect(pos <= 0 || pos >= end).toBe(true);
    for (const g of dropGaps(doc, at('table'))) {
      const parent = doc.resolve(g.at).parent.type.name;
      expect(['doc', 'toggle']).toContain(parent);
    }
    // Not before a toggle's first line.
    expect(offers('a')).not.toContain(1);
  });

  it('does not let a checklist lose its only to-do', () => {
    setup({ type: 'checklist', content: [todos(todo('sole'))] }, p('a'));
    expect(offers('sole')).toEqual([]);
    expect(move('sole', editor.state.doc.content.size)).toBe(false);
  });

  it('keeps to-dos and bulleted items in their own lists', () => {
    setup(todos(todo('t')), p('x'), ul(item('a'), item('b')));
    expect(offers('t')).not.toContain(at('b'));
    expect(move('t', at('b'))).toBe(false);
  });

  it('has no block for lists as a whole, table cells or a toggle first line', () => {
    setup(toggle(p('T'), p('in')), ul(item('a')), table('cell'));
    const kinds = blockPositions(editor.state.doc).map((pos) => editor.state.doc.nodeAt(pos)!.type.name);
    expect(kinds.slice(0, 4)).toEqual(['toggle', 'paragraph', 'listItem', 'table']);
    expect(kinds).toHaveLength(5); // and the empty last line
  });
});
