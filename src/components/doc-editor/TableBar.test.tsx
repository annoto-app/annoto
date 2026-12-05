import { describe, it, expect } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import type { Editor } from '@tiptap/core';
import type { ProseMirrorJSON } from '../../types/domain';
import { DocEditor } from './DocEditor';

const p = (text: string): ProseMirrorJSON => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const row = (type: string, ...texts: string[]): ProseMirrorJSON => ({ type: 'tableRow', content: texts.map((t) => ({ type, content: [p(t)] })) });
const doc: ProseMirrorJSON = { type: 'doc', content: [
  { type: 'table', content: [row('tableHeader', 'Name', 'Role'), row('tableCell', 'Ada', 'Lead')] },
  p('after'),
] };

async function setup(): Promise<Editor> {
  render(<DocEditor objectId="o1" doc={doc} onChange={() => {}} />);
  await screen.findByText('Ada');
  return (document.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;
}

const rows = (editor: Editor) => {
  const out: string[][] = [];
  editor.state.doc.descendants((n) => {
    if (n.type.name === 'tableRow') out.push([]);
    if (/^table(Cell|Header)$/.test(n.type.name)) { out[out.length - 1].push(n.textContent); return false; }
    return true;
  });
  return out;
};

describe('TableBar', () => {
  it('shows under the table only while the caret is in it', async () => {
    const editor = await setup();
    // The note opens with its caret in the table: no bar until it is focused.
    expect(screen.queryByRole('toolbar', { name: 'Table actions' })).toBeNull();
    act(() => { editor.commands.focus(4); });
    expect(await screen.findByRole('toolbar', { name: 'Table actions' })).toBeTruthy();
    act(() => { editor.commands.setTextSelection(editor.state.doc.content.size - 2); });
    expect(screen.queryByRole('toolbar', { name: 'Table actions' })).toBeNull();
  });

  it('adds a row below and a column to the right of the caret', async () => {
    const editor = await setup();
    act(() => { editor.commands.focus(4); });
    fireEvent.mouseDown(await screen.findByRole('button', { name: 'Row below' }));
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Column right' }));
    expect(rows(editor)).toEqual([['Name', '', 'Role'], ['', '', ''], ['Ada', '', 'Lead']]);
  });

  it('runs any table action from its menu', async () => {
    const editor = await setup();
    act(() => { editor.commands.focus(4); });
    fireEvent.click(await screen.findByRole('button', { name: 'Table options' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /^Delete column/ }));
    expect(rows(editor)).toEqual([['Role'], ['Lead']]);
    fireEvent.click(screen.getByRole('button', { name: 'Table options' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /^Delete table/ }));
    expect(editor.getHTML()).not.toContain('<table');
    expect(screen.queryByRole('toolbar', { name: 'Table actions' })).toBeNull();
  });

  it('gives way to the block bar when Esc selects the whole table', async () => {
    const editor = await setup();
    act(() => { editor.commands.focus(4); });
    await screen.findByRole('toolbar', { name: 'Table actions' });
    fireEvent.keyDown(editor.view.dom, { key: 'Escape' });
    expect(await screen.findByRole('toolbar', { name: 'Block actions' })).toBeTruthy();
    expect(screen.queryByRole('toolbar', { name: 'Table actions' })).toBeNull();
  });
});
