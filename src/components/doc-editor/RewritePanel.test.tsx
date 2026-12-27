import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Editor } from '@tiptap/core';
import { createStore } from 'zustand/vanilla';
import { richDocExtensions } from '../../lib/editor/extensions';
import { webDictationClient } from '../../lib/dictation/client';
import { createDictationStore } from '../../stores/useDictationStore';
import { DictationProvider } from '../../stores/DictationContext';
import { ListenProvider } from '../../stores/ListenContext';
import type { ListenState } from '../../stores/useListenStore';
import type { ModelState } from '../../lib/listen/types';
import { BAR_KEY } from './barKey';
import { RewritePanel } from './RewritePanel';
import { SelectionBarTools } from './SelectionBar';
import { isMac } from '../../lib/keymap/keymap';

let editor: Editor;
let edit: ReturnType<typeof vi.fn<(text: string, instruction: string) => Promise<string>>>;

function listenWith(summaryModel: ModelState) {
  return createStore<ListenState>(() => ({ summaryModel }) as unknown as ListenState);
}

function setup(ui: (e: Editor) => React.ReactElement, model: ModelState = { state: 'ready' }) {
  editor = new Editor({ extensions: richDocExtensions('p'), content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'we need milk now' }] }] } });
  editor.commands.setTextSelection({ from: 9, to: 13 }); // "milk"
  const dictation = createDictationStore({ ...webDictationClient, edit });
  return render(<ListenProvider store={listenWith(model)}><DictationProvider store={dictation}>{ui(editor)}</DictationProvider></ListenProvider>);
}

beforeEach(() => { edit = vi.fn(async () => 'oat milk'); });
afterEach(() => { editor?.destroy(); delete (globalThis as { isTauri?: boolean }).isTauri; });

describe('RewritePanel', () => {
  it('runs the highlighted ready-made rewrite on ↵ and puts the answer in place of the selection', async () => {
    const onClose = vi.fn();
    setup((e) => <RewritePanel editor={e} onClose={onClose} />);
    const field = screen.getByRole('combobox', { name: 'How to rewrite it' });
    expect(field).toHaveFocus();
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    expect(screen.getByRole('option', { name: 'Make it shorter' })).toHaveAttribute('aria-selected', 'true');
    await act(async () => { fireEvent.keyDown(field, { key: 'Enter' }); });
    expect(edit).toHaveBeenCalledWith('milk', 'make it shorter');
    expect(editor.getText()).toBe('we need oat milk now');
    expect(onClose).toHaveBeenCalled();
  });

  it('shows the bar at once and takes the caret, however soon after the selection it opens', () => {
    const shown: unknown[] = [];
    setup((e) => { e.on('transaction', ({ transaction }) => { shown.push(transaction.getMeta(BAR_KEY)); }); return <RewritePanel editor={e} onClose={() => {}} />; });
    expect(shown).toContain('show');
    expect(screen.getByRole('combobox')).toHaveFocus();
  });

  it('runs what is typed as the instruction', async () => {
    setup((e) => <RewritePanel editor={e} onClose={() => {}} />);
    const field = screen.getByRole('combobox');
    fireEvent.change(field, { target: { value: 'in Italian' } });
    expect(field).not.toHaveAttribute('aria-activedescendant');
    await act(async () => { fireEvent.keyDown(field, { key: 'Enter' }); });
    expect(edit).toHaveBeenCalledWith('milk', 'in Italian');
  });

  it('turns the answer into to-dos for Turn into to-dos', async () => {
    edit.mockResolvedValue('- Milk\n- Eggs');
    setup((e) => <RewritePanel editor={e} onClose={() => {}} />);
    await act(async () => { fireEvent.mouseDown(screen.getByRole('option', { name: 'Turn into to-dos' })); });
    expect(editor.getJSON().content?.some((n) => n.type === 'taskList')).toBe(true);
  });

  it('says what went wrong and leaves the text as it was', async () => {
    edit.mockRejectedValue(new Error('The summary engine is busy with a meeting summary.'));
    setup((e) => <RewritePanel editor={e} onClose={() => {}} />);
    await act(async () => { fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' }); });
    expect(screen.getByRole('alert')).toHaveTextContent('Not rewritten: The summary engine is busy');
    expect(editor.getText()).toBe('we need milk now');
  });

  it('drops an answer that comes after it closed', async () => {
    let answer: (text: string) => void = () => {};
    edit.mockImplementation(() => new Promise((done) => { answer = done; }));
    const view = setup((e) => <RewritePanel editor={e} onClose={() => {}} />);
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
    expect(screen.getByRole('status')).toHaveTextContent('Rewriting on this computer');
    view.unmount(); // a click away closed it
    await act(async () => { answer('water'); });
    expect(editor.getText()).toBe('we need milk now');
  });

  it('points to the writing model while it is not there, and asks nothing', () => {
    setup((e) => <RewritePanel editor={e} onClose={() => {}} />, { state: 'downloading', progress: 0.42 });
    expect(screen.getByRole('status')).toHaveTextContent('The writing model is downloading (42%)');
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
    expect(edit).not.toHaveBeenCalled();
  });

  it('closes on Esc', () => {
    const onClose = vi.fn();
    setup((e) => <RewritePanel editor={e} onClose={onClose} />);
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });
});

describe('SelectionBarTools › Rewrite', () => {
  it('is offered in the desktop app and opens the panel', () => {
    (globalThis as { isTauri?: boolean }).isTauri = true;
    const onRewrite = vi.fn();
    const view = setup((e) => <SelectionBarTools editor={e} onRewrite={onRewrite} />);
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Rewrite' }));
    expect(onRewrite).toHaveBeenCalledWith(true);
    view.unmount();
    editor.destroy();
    setup((e) => <SelectionBarTools editor={e} rewrite onRewrite={onRewrite} />);
    expect(screen.getByRole('listbox', { name: 'Ready-made rewrites' })).toBeInTheDocument();
  });

  it('is not offered in the browser, nor where the writing model has no build', () => {
    const view = setup((e) => <SelectionBarTools editor={e} onRewrite={() => {}} />);
    expect(screen.queryByRole('button', { name: 'Rewrite' })).toBeNull();
    view.unmount();
    editor.destroy();
    (globalThis as { isTauri?: boolean }).isTauri = true;
    setup((e) => <SelectionBarTools editor={e} onRewrite={() => {}} />, { state: 'unavailable' });
    expect(screen.queryByRole('button', { name: 'Rewrite' })).toBeNull();
  });
});

describe('DocEditor › ⌘J', () => {
  it('opens the bar on Rewrite over a text selection', async () => {
    (globalThis as { isTauri?: boolean }).isTauri = true;
    const { DocEditor } = await import('./DocEditor');
    const ready = listenWith({ state: 'ready' });
    const view = render(<ListenProvider store={ready}><DocEditor objectId="o1" doc={{ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hello world' }] }] }} onChange={() => {}} /></ListenProvider>);
    await screen.findByText('hello world');
    const pm = document.querySelector('.ProseMirror') as HTMLElement & { editor: Editor };
    act(() => { pm.editor.commands.setTextSelection({ from: 1, to: 6 }); });
    const press = () => fireEvent.keyDown(pm, { key: 'j', code: 'KeyJ', metaKey: isMac(), ctrlKey: !isMac() });
    press();
    expect(await screen.findByRole('listbox', { name: 'Ready-made rewrites' })).toBeInTheDocument();
    // Esc goes back to the tools, and the shortcut opens it again.
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Escape' });
    expect(await screen.findByRole('button', { name: 'Bold' })).toBeInTheDocument();
    press();
    expect(await screen.findByRole('listbox', { name: 'Ready-made rewrites' })).toBeInTheDocument();
    view.unmount();
  });
});
