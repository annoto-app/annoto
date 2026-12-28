import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Editor } from '@tiptap/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { stubPhone } from '../../hooks/testPhone';
import { DocEditor } from './DocEditor';

const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Look at' }] }] };

/** The note open on a phone, the caret at the end of its line. */
async function write(content: typeof doc | { type: 'doc'; content: { type: 'paragraph' }[] } = doc): Promise<Editor> {
  render(<DocEditor objectId="o1" doc={content} onChange={() => {}} />);
  await waitFor(() => expect(document.querySelector('.ProseMirror')).not.toBeNull());
  const { editor } = document.querySelector('.ProseMirror') as HTMLElement & { editor: Editor };
  act(() => { editor.commands.focus('end'); });
  await screen.findByRole('toolbar', { name: 'Writing tools' });
  return editor;
}
const press = (name: string) => fireEvent.mouseDown(screen.getByRole('button', { name }));

beforeEach(() => { stubPhone(true); });

describe('the tools over a phone keyboard', () => {
  it('show while the note is written, and leave with the keyboard', async () => {
    await write();
    press('Hide keyboard');
    await waitFor(() => expect(screen.queryByRole('toolbar', { name: 'Writing tools' })).toBeNull());
  });

  it('turn the line into a to-do, and indent it: a phone has no Tab key', async () => {
    const editor = await write();
    expect(screen.queryByRole('button', { name: 'Indent' })).toBeNull();
    press('To-do');
    expect(editor.isActive('taskList')).toBe(true);
    expect(await screen.findByRole('button', { name: 'To-do' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Indent' })).toBeInTheDocument();
    press('Undo');
    expect(editor.isActive('taskList')).toBe(false);
  });

  it('open the menu of blocks after a word, every block in one list, and close it again', async () => {
    const editor = await write();
    press('Add a block');
    expect(editor.getText()).toBe('Look at /');
    expect(await screen.findByRole('menuitem', { name: /^Heading 2/ })).toBeInTheDocument(); // on a computer: under Heading
    press('Add a block');
    expect(editor.getText()).toBe('Look at ');
    await waitFor(() => expect(screen.queryByRole('menuitem', { name: /^Heading 2/ })).toBeNull());
  });

  it('change the text that is selected, and stay while its web address is typed', async () => {
    const editor = await write();
    act(() => { editor.commands.setTextSelection({ from: 1, to: 5 }); });
    await screen.findByRole('button', { name: 'Highlight' });
    press('Link');
    const field = screen.getByRole('textbox', { name: 'Link URL' });
    expect(field).toHaveFocus();
    fireEvent.change(field, { target: { value: 'example.com' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(editor.getAttributes('link').href).toBe('https://example.com');
  });

  it('are named by the hint of an empty note', async () => {
    await write({ type: 'doc', content: [{ type: 'paragraph' }] });
    expect(document.querySelector('[data-placeholder]')).toHaveAttribute('data-placeholder', 'Type, or tap + for blocks');
  });

  it('are not on a computer', async () => {
    stubPhone(false);
    render(<DocEditor objectId="o1" doc={doc} onChange={() => {}} />);
    await screen.findByText('Look at');
    const { editor } = document.querySelector('.ProseMirror') as HTMLElement & { editor: Editor };
    act(() => { editor.commands.focus('end'); });
    expect(screen.queryByRole('toolbar', { name: 'Writing tools' })).toBeNull();
  });
});
