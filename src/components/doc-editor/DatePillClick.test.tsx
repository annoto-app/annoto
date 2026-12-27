import { describe, it, expect, vi } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { useEditor, EditorContent } from '@tiptap/react';
import { richDocExtensions } from '../../lib/editor/extensions';
import { pillAttrs } from '../../lib/editor/repeatTodo';
import { parseRule } from '../../lib/tasks/repeat';
import { todayIso } from '../../lib/date/day';
import type { ProseMirrorJSON } from '../../types/domain';
import { DatePillClick, datePillClickKey } from './DatePillClick';
import { DatePillPicker } from './DatePillPicker';

const DUE = '2099-01-05';

function todoDoc(attrs: Record<string, unknown>): ProseMirrorJSON {
  return {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Intro' }] },
      {
        type: 'taskList',
        content: [{
          type: 'taskItem',
          attrs: { id: 't1', checked: false },
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Water plants ' }, { type: 'dueDate', attrs }] }],
        }],
      },
    ],
  };
}

async function mount(doc: ProseMirrorJSON, editable = true): Promise<Editor> {
  let editor: Editor | null = null;
  function Harness(): ReactElement {
    const ed = useEditor({ extensions: [...richDocExtensions('p'), DatePillClick], content: doc, editable });
    editor = ed;
    return <EditorContent editor={ed} />;
  }
  render(<Harness />);
  await waitFor(() => expect(editor?.view.dom.querySelector('[data-due-date]')).toBeTruthy());
  act(() => editor!.view.dispatch(editor!.state.tr)); // as the note editor does when it opens: the to-do gets its state
  return editor!;
}

function pillAt(editor: Editor): { node: PMNode; pos: number } {
  let found: { node: PMNode; pos: number } | null = null;
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'dueDate') found = { node, pos };
  });
  return found!;
}

/** jsdom can't hit-test a mouse click, so call the plugin's click handler the way ProseMirror does. */
async function clickPill(editor: Editor): Promise<boolean> {
  const { node, pos } = pillAt(editor);
  const plugin = datePillClickKey.get(editor.state);
  let handled = false;
  await act(async () => { // the menu is drawn a moment after the click
    handled = Boolean(plugin?.props.handleClickOn?.call(plugin, editor.view, pos + 1, node, pos, new MouseEvent('click'), true));
  });
  return handled;
}

/** A pick or Escape hands the focus back to the note one frame later; a click before that would lose its menu. */
const backInNote = (editor: Editor): Promise<void> => waitFor(() => expect(editor.view.hasFocus()).toBe(true));

const field = (): HTMLInputElement => screen.getByRole('combobox', { name: 'Date or repeat' });

describe('DatePillPicker', () => {
  const rows = [{ date: '2026-12-05', label: 'Today' }, { date: '2026-12-06', label: 'Tomorrow' }];

  it('moves through the rows with the arrows and picks with Enter, focus staying in the field', () => {
    const onPick = vi.fn();
    render(<DatePillPicker items={() => rows} onPick={onPick} onCancel={() => {}} onClose={() => {}} />);
    expect(document.activeElement).toBe(field());
    fireEvent.keyDown(field(), { key: 'ArrowDown' });
    expect(screen.getByRole('option', { name: /Tomorrow/ }).getAttribute('aria-selected')).toBe('true');
    expect(field().getAttribute('aria-activedescendant')).toBe(screen.getByRole('option', { name: /Tomorrow/ }).id);
    fireEvent.keyDown(field(), { key: 'ArrowUp' });
    fireEvent.keyDown(field(), { key: 'ArrowUp' });
    fireEvent.keyDown(field(), { key: 'Enter' });
    expect(onPick).toHaveBeenCalledWith(rows[1]);
  });

  it('asks for the rows of what is typed and says so when nothing matches', () => {
    const items = vi.fn((q: string) => (q === 'zz' ? [] : rows));
    render(<DatePillPicker items={items} onPick={() => {}} onCancel={() => {}} onClose={() => {}} />);
    fireEvent.change(field(), { target: { value: 'zz' } });
    expect(items).toHaveBeenLastCalledWith('zz');
    expect(screen.getByText('No date or repeat matches')).toBeTruthy();
    expect(screen.queryAllByRole('option')).toHaveLength(0);
  });

  it('Escape cancels; leaving the field closes', () => {
    const onCancel = vi.fn();
    const onClose = vi.fn();
    render(<DatePillPicker items={() => rows} onPick={() => {}} onCancel={onCancel} onClose={onClose} />);
    fireEvent.keyDown(field(), { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);
    fireEvent.blur(field());
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('clicking a date pill', () => {
  it("opens the `!` menu at the to-do: dates and repeat picks, though the cursor is elsewhere", async () => {
    const editor = await mount(todoDoc(pillAttrs(DUE, '', null)));
    editor.commands.setTextSelection(2);
    expect(await clickPill(editor)).toBe(true);
    expect(screen.getByRole('option', { name: /Tomorrow/ })).toBeTruthy();
    expect(screen.getByRole('option', { name: /Every day/ })).toBeTruthy();
    expect(document.activeElement).toBe(field());
  });

  it('a picked date replaces the pill in place', async () => {
    const editor = await mount(todoDoc(pillAttrs(DUE, '', null)));
    await clickPill(editor);
    fireEvent.mouseDown(screen.getByRole('option', { name: /Today/ }));
    expect(pillAt(editor).node.attrs.date).toBe(todayIso());
    expect(editor.state.doc.textContent).toBe('IntroWater plants ');
    expect(editor.state.selection.empty).toBe(true);
    expect(editor.state.selection.from).toBe(pillAt(editor).pos + 1);
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('a typed rule makes the to-do repeat; Don\'t repeat keeps the date and drops the rule', async () => {
    const editor = await mount(todoDoc(pillAttrs(DUE, '', null)));
    await clickPill(editor);
    fireEvent.change(field(), { target: { value: 'every 3 days' } });
    fireEvent.keyDown(field(), { key: 'Enter' });
    expect(parseRule(pillAt(editor).node.attrs.repeat)).toEqual({ freq: 'daily', interval: 3 });
    const date = pillAt(editor).node.attrs.date;

    await backInNote(editor);
    await clickPill(editor);
    fireEvent.mouseDown(screen.getByRole('option', { name: /Don't repeat/ }));
    expect(pillAt(editor).node.attrs).toEqual(expect.objectContaining({ date, repeat: null, label: date }));
  });

  it('Escape closes without a change; an edit to the note closes it too', async () => {
    const editor = await mount(todoDoc(pillAttrs(DUE, '', null)));
    const before = editor.getJSON();
    await clickPill(editor);
    fireEvent.keyDown(field(), { key: 'Escape' });
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(editor.getJSON()).toEqual(before);
    // The caret sits after the pill, so a key typed now can't replace it.
    expect(editor.state.selection.empty).toBe(true);
    expect(editor.state.selection.from).toBe(pillAt(editor).pos + 1);

    await backInNote(editor);
    await clickPill(editor);
    act(() => {
      editor.commands.insertContentAt(1, 'X');
    });
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('does nothing in a read-only note', async () => {
    const editor = await mount(todoDoc(pillAttrs(DUE, '', null)), false);
    expect(await clickPill(editor)).toBe(false);
    expect(screen.queryByRole('combobox')).toBeNull();
  });
});
