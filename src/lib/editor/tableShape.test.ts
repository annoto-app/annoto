// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';
import type { ProseMirrorJSON } from '../../types/domain';
import { richDocExtensions } from './extensions';
import { tableShape } from './tableShape';

let editor: Editor;
afterEach(() => editor?.destroy());

const p = (text = ''): ProseMirrorJSON => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : undefined });
const cell = (type: string, text: string, attrs?: Record<string, unknown>): ProseMirrorJSON => ({ type, attrs, content: [p(text)] });
const row = (type: string, ...texts: string[]): ProseMirrorJSON => ({ type: 'tableRow', content: texts.map((t) => cell(type, t)) });
const table = (header: string[], ...body: string[][]): ProseMirrorJSON =>
  ({ type: 'table', content: [row('tableHeader', ...header), ...body.map((r) => row('tableCell', ...r))] });

function setup(...content: ProseMirrorJSON[]): Editor {
  editor = new Editor({ extensions: richDocExtensions('p'), content: { type: 'doc', content } });
  return editor;
}
const shapeOf = (json: ProseMirrorJSON) => tableShape(setup(json).state.doc.firstChild!);
const wrapper = () => editor.view.dom.querySelector<HTMLElement>('.tableWrapper')!;
const cellOf = (text: string) => [...editor.view.dom.querySelectorAll<HTMLElement>('td, th')].find((c) => c.textContent === text)!;

describe('tableShape', () => {
  it('knows a timetable by its first column, with a row or two in words', () => {
    expect(shapeOf(table(['Time', 'Stop'], ['10:00', 'Castle'], ['11:15–12:00', 'Library'], ['Afternoon', 'Departure'])).byTime).toBe(true);
  });

  it('does not take a column of prices or names for times', () => {
    expect(shapeOf(table(['Price', 'What'], ['10.30', 'Castle'], ['11.15', 'Library'])).byTime).toBe(false);
    expect(shapeOf(table(['Day', 'Stop'], ['Thu 5', 'Castle'], ['10:00', 'Library'], ['Sat 7', 'Market'])).byTime).toBe(false);
  });

  it('reads as entries in a narrow place with a header row and three columns', () => {
    expect(shapeOf(table(['A', 'B', 'C'], ['1', '2', '3'])).stacks).toBe(true);
    expect(shapeOf(table(['A', 'B'], ['1', '2'])).stacks).toBe(false);
    expect(shapeOf({ type: 'table', content: [row('tableCell', 'a', 'b', 'c')] }).stacks).toBe(false);
  });

  it('waits for the names of the columns; the first may have none', () => {
    expect(shapeOf(table(['', 'Plan A', 'Plan B'], ['Price', '10 €', '15 €'])).stacks).toBe(true);
    expect(shapeOf(table(['Day', '', ''], ['', '', ''])).stacks).toBe(false);
  });

  it('stays a grid when cells are merged: an entry could not say which column they are', () => {
    const merged: ProseMirrorJSON = { type: 'table', content: [
      row('tableHeader', 'A', 'B', 'C'),
      { type: 'tableRow', content: [cell('tableCell', 'wide', { colspan: 2 }), cell('tableCell', 'c')] },
    ] };
    expect(shapeOf(merged).stacks).toBe(false);
  });
});

describe('how a table is drawn', () => {
  it('keeps the name of a row and a value in figures on one line, and lets words wrap', () => {
    const inFigures = ['+39 000 555 0101', '18:30–23:30', '9–12 °C', '1,215.95 €', '15 min'];
    setup(table(['Place', 'Note'], ['Casa Verdi', 'Jazz and blues'], ...inFigures.map((t) => ['Late Five, by the old station', t])));
    for (const text of ['Casa Verdi', ...inFigures]) expect([text, cellOf(text).classList.contains('is-short')]).toEqual([text, true]);
    for (const text of ['Jazz and blues', 'Late Five, by the old station']) expect([text, cellOf(text).classList.contains('is-short')]).toEqual([text, false]);
  });

  it('makes the words of a table with many columns a step smaller', () => {
    setup(table(['A', 'B', 'C', 'D', 'E'], ['1', '2', '3', '4', '5']), table(['A', 'B', 'C', 'D'], ['1', '2', '3', '4']));
    const [five, four] = editor.view.dom.querySelectorAll<HTMLElement>('.tableWrapper');
    expect([five.dataset.dense, four.dataset.dense]).toEqual(['', undefined]);
  });

  it('lets a column someone made narrow wrap', () => {
    setup({ type: 'table', content: [{ type: 'tableRow', content: [cell('tableCell', 'Casa Verdi', { colwidth: [60] }), cell('tableCell', '10:00')] }] });
    expect(cellOf('Casa Verdi').classList.contains('is-short')).toBe(false);
    expect(cellOf('10:00').classList.contains('is-short')).toBe(true);
  });

  it('breaks a long address instead of widening the table', () => {
    setup(table(['Link', 'Note'], ['https://example.com/a/very/long/address', 'ok']));
    expect(cellOf('https://example.com/a/very/long/address').classList.contains('is-long-word')).toBe(true);
  });

  it('lines up a column of amounts on the right, with its header', () => {
    setup(table(['Item', 'Cost'], ['Castle', '10 €'], ['Library', '1,215.95 €'], ['Walk', '']));
    for (const text of ['Cost', '10 €', '1,215.95 €']) expect(cellOf(text).classList.contains('is-amount')).toBe(true);
    expect(cellOf('Castle').classList.contains('is-amount')).toBe(false);
  });

  it('does not take phone numbers, times or one lone number for amounts', () => {
    setup(table(['Phone', 'From', 'Seats'], ['+39 000 555 010', '10:00', '4'], ['+39 000 555 011', '11:00', 'many']));
    expect(editor.view.dom.querySelector('.is-amount')).toBeNull();
  });

  it('gives each cell the name of its column, and keeps it right as the header is typed', () => {
    setup(table(['Place', 'Kind'], ['Casa Verdi', 'Tavern']));
    expect(cellOf('Tavern').dataset.label).toBe('Kind');
    expect(cellOf('Kind').dataset.label).toBeUndefined();
    let at = 0;
    editor.state.doc.descendants((n, pos) => { if (n.isText && n.text === 'Kind') at = pos + 4; });
    editor.commands.insertContentAt(at, 's');
    expect(cellOf('Tavern').dataset.label).toBe('Kinds');
  });

  it('marks the table that holds the caret', () => {
    setup(table(['A', 'B'], ['1', '2']), p('after'));
    editor.commands.setTextSelection(4);
    expect(wrapper().classList.contains('is-active')).toBe(true);
    editor.commands.setTextSelection(editor.state.doc.content.size - 2);
    expect(wrapper().classList.contains('is-active')).toBe(false);
  });

  it('knows when the caret is in the first row, where the columns get their names', () => {
    setup(table(['A', 'B', 'C'], ['one', 'two', 'three']));
    editor.commands.setTextSelection(4);
    expect(wrapper().classList.contains('is-naming')).toBe(true);
    editor.commands.setTextSelection(editor.state.doc.content.size - 5);
    expect(wrapper().className).toBe('tableWrapper is-active');
  });

  it('writes nothing of this in the note', () => {
    const json = table(['Time', 'Stop', 'Cost'], ['10:00', 'Castle', '10 €'], ['11:00', 'Library', '15 €']);
    setup(json);
    expect(wrapper().dataset.byTime).toBe('');
    expect(wrapper().dataset.stacks).toBe('');
    expect(JSON.stringify(editor.getJSON())).not.toMatch(/is-short|label|byTime|stacks/);
  });
});
