// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';
import { CellSelection } from '@tiptap/pm/tables';
import type { ProseMirrorJSON } from '../../types/domain';
import { richDocExtensions } from './extensions';
import { pipeCells } from './TableNodes';
import { searchSlash } from './slashItems';

let editor: Editor;
afterEach(() => editor?.destroy());

const p = (text = ''): ProseMirrorJSON => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : undefined });
const cell = (type: string, text = ''): ProseMirrorJSON => ({ type, content: [p(text)] });
const row = (type: string, ...texts: string[]): ProseMirrorJSON => ({ type: 'tableRow', content: texts.map((t) => cell(type, t)) });
const table = (header: string[], ...body: string[][]): ProseMirrorJSON =>
  ({ type: 'table', content: [row('tableHeader', ...header), ...body.map((r) => row('tableCell', ...r))] });

function setup(...content: ProseMirrorJSON[]): Editor {
  editor = new Editor({ extensions: richDocExtensions('p'), content: { type: 'doc', content } });
  return editor;
}
const key = (key: string, mods: { ctrlKey?: boolean; altKey?: boolean; shiftKey?: boolean } = {}) =>
  editor.view.someProp('handleKeyDown', (f) => f(editor.view, new KeyboardEvent('keydown', { key, ...mods }))) ?? false;
/** The table's text as rows of cells. */
const grid = () => {
  const out: string[][] = [];
  editor.state.doc.descendants((n) => {
    if (n.type.name === 'tableRow') out.push([]);
    if (n.type.name === 'tableCell' || n.type.name === 'tableHeader') { out[out.length - 1].push(n.textContent); return false; }
    return true;
  });
  return out;
};
describe('pipeCells', () => {
  it('reads a Markdown table row', () => {
    expect(pipeCells('| Name | Role |')).toEqual(['Name', 'Role']);
    expect(pipeCells('|a|b|c|')).toEqual(['a', 'b', 'c']);
  });

  it('keeps an escaped pipe in its cell', () => {
    expect(pipeCells('| a \\| b | c |')).toEqual(['a | b', 'c']);
  });

  it('allows empty cells', () => {
    expect(pipeCells('|  |  |')).toEqual(['', '']);
  });

  it('wants two columns and a pipe at both ends', () => {
    expect(pipeCells('| only |')).toBeNull();
    expect(pipeCells('a | b')).toBeNull();
    expect(pipeCells('| a | b')).toBeNull();
    expect(pipeCells('plain text')).toBeNull();
  });
});

describe('tables in the note editor', () => {
  it('turns a typed Markdown row into a table on Enter, caret in the first body cell', () => {
    setup(p('| Name | Role |'));
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    expect(key('Enter')).toBe(true);
    expect(editor.state.doc.firstChild?.type.name).toBe('table');
    expect(grid()).toEqual([['Name', 'Role'], ['', '']]);
    expect(editor.state.doc.firstChild?.firstChild?.firstChild?.type.name).toBe('tableHeader');
    editor.commands.insertContent('Ada');
    expect(grid()).toEqual([['Name', 'Role'], ['Ada', '']]);
  });

  it('leaves Enter alone away from a top-level row of pipes', () => {
    const noTable = () => !editor.getHTML().includes('<table');
    setup(p('| Name |'));
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    key('Enter');
    expect(noTable()).toBe(true);

    editor.destroy();
    setup({ type: 'bulletList', content: [{ type: 'listItem', content: [p('| a | b |')] }] });
    editor.commands.setTextSelection(3 + '| a | b |'.length); // end of the item's line
    key('Enter');
    expect(noTable()).toBe(true);

    editor.destroy();
    setup(p('| a | b |'));
    editor.commands.setTextSelection(3); // caret mid-line
    key('Enter');
    expect(noTable()).toBe(true);
  });

  it('adds rows and columns with ⌘⌥ and the arrows', () => {
    setup(table(['a', 'b'], ['c', 'd']));
    editor.commands.setTextSelection(4); // in "a"
    expect(key('ArrowDown', { ctrlKey: true, altKey: true })).toBe(true);
    expect(grid()).toEqual([['a', 'b'], ['', ''], ['c', 'd']]);
    expect(key('ArrowRight', { ctrlKey: true, altKey: true })).toBe(true);
    expect(grid()).toEqual([['a', '', 'b'], ['', '', ''], ['c', '', 'd']]);
    expect(key('ArrowLeft', { ctrlKey: true, altKey: true })).toBe(true);
    expect(key('ArrowUp', { ctrlKey: true, altKey: true })).toBe(true);
    expect(grid()).toEqual([['', '', '', ''], ['', 'a', '', 'b'], ['', '', '', ''], ['', 'c', '', 'd']]);
  });

  it('/table inserts a 3 × 3 table with a header row, the caret in its first cell', () => {
    setup(p());
    searchSlash('table', { templates: [], inTodo: false })[0].run(editor);
    expect(grid()).toEqual([['', '', ''], ['', '', ''], ['', '', '']]);
    expect(editor.state.doc.firstChild?.firstChild?.firstChild?.type.name).toBe('tableHeader');
    editor.commands.insertContent('Name');
    expect(grid()[0][0]).toBe('Name');
  });

  it('runs the table actions from the slash menu at the caret', () => {
    setup(table(['a', 'b'], ['c', 'd']));
    editor.commands.setTextSelection(4);
    const run = (label: string) => searchSlash(label, { templates: [], inTodo: false, inTable: true })[0].run(editor);
    run('Header row');
    expect(editor.state.doc.firstChild?.firstChild?.firstChild?.type.name).toBe('tableCell');
    run('Column right');
    run('Delete row');
    expect(grid()).toEqual([['c', '', 'd']]);
    run('Delete table');
    expect(editor.getHTML()).not.toContain('<table');
  });

  it('reads a table from HTML, as pasted from a web page, a list in a cell kept', () => {
    editor = new Editor({ extensions: richDocExtensions('p'), content: '<table><tr><th>Name</th><th>Role</th></tr><tr><td><ul><li>Ada</li></ul></td><td>Lead</td></tr></table>' });
    expect(editor.state.doc.firstChild?.type.name).toBe('table');
    expect(grid()).toEqual([['Name', 'Role'], ['Ada', 'Lead']]);
    expect(editor.getHTML()).toContain('<td colspan="1" rowspan="1"><ul>');
  });

  it('leaves ⌘⌥ arrows alone outside a table', () => {
    setup(p('text'));
    expect(key('ArrowDown', { ctrlKey: true, altKey: true })).toBe(false);
  });

  it('Tab moves to the next cell and adds a row after the last one', () => {
    setup(table(['a', 'b'], ['c', 'd']));
    editor.commands.setTextSelection(4);
    // Each cell it lands on comes selected, so typing replaces it.
    expect(key('Tab')).toBe(true);
    editor.commands.insertContent('B');
    expect(grid()).toEqual([['a', 'B'], ['c', 'd']]);
    expect(key('Tab', { shiftKey: true })).toBe(true);
    editor.commands.insertContent('A');
    expect(grid()[0][0]).toBe('A');
    key('Tab'); key('Tab'); key('Tab'); key('Tab');
    expect(grid()).toEqual([['A', 'B'], ['c', 'd'], ['', '']]);
  });

  it('⌫ on whole selected rows deletes them, on whole columns deletes those', () => {
    setup(table(['a', 'b'], ['c', 'd'], ['e', 'f']));
    const cells: number[] = [];
    editor.state.doc.descendants((n, pos) => { if (/^table(Cell|Header)$/.test(n.type.name)) cells.push(pos); });
    // cells: a b / c d / e f
    editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, cells[2], cells[3])));
    expect(key('Backspace')).toBe(true);
    expect(grid()).toEqual([['a', 'b'], ['e', 'f']]);

    const now: number[] = [];
    editor.state.doc.descendants((n, pos) => { if (/^table(Cell|Header)$/.test(n.type.name)) now.push(pos); });
    editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, now[1], now[3])));
    expect(key('Backspace')).toBe(true);
    expect(grid()).toEqual([['a'], ['e']]);
  });

  it('⌫ on some cells only clears them', () => {
    setup(table(['a', 'b'], ['c', 'd']));
    const cells: number[] = [];
    editor.state.doc.descendants((n, pos) => { if (/^table(Cell|Header)$/.test(n.type.name)) cells.push(pos); });
    editor.view.dispatch(editor.state.tr.setSelection(CellSelection.create(editor.state.doc, cells[0])));
    key('Backspace');
    expect(grid()).toEqual([['', 'b'], ['c', 'd']]);
  });
});
