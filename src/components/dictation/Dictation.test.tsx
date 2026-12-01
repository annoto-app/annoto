import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { Editor } from '@tiptap/core';
import { richDocExtensions } from '../../lib/editor/extensions';
import type { DictationClient, DictationLine } from '../../lib/dictation/client';
import { createDictationStore } from '../../stores/useDictationStore';
import { DictationProvider } from '../../stores/DictationContext';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import type { WorkspaceStore } from '../../stores/useWorkspaceStore';
import { DICTATE_EVENT } from '../../lib/dictation/targets';
import { Dictation } from './Dictation';

let editor: Editor | null = null;
afterEach(() => { editor?.destroy(); editor = null; document.body.innerHTML = ''; });

/** A note's editor on the page, as DocEditor mounts it, with the caret in it. */
function noteWithCaret(): Editor {
  const wrap = document.createElement('div');
  wrap.className = 'doc-editor';
  document.body.append(wrap);
  editor = new Editor({ element: wrap, extensions: richDocExtensions('p'), content: { type: 'doc', content: [{ type: 'paragraph' }] } });
  editor.commands.focus('end');
  (editor.view.dom as HTMLElement).focus();
  return editor;
}

function setup() {
  let listener: ((l: DictationLine) => void) | null = null;
  const client = {
    start: vi.fn(async () => 1), stop: vi.fn(async () => {}), cancel: vi.fn(async () => {}),
    tidy: vi.fn(async (t: string) => ({ text: `${t[0].toUpperCase()}${t.slice(1)}.`, note: null })),
    edit: vi.fn(async (t: string, i: string) => `${t} (${i})`),
    onLine: vi.fn(async (cb: (l: DictationLine) => void) => { listener = cb; return () => {}; }),
  } satisfies DictationClient;
  let now = 0;
  const store = createDictationStore(client, { now: () => now, after: () => () => {} });
  void store.getState().init();
  const captureBlock = vi.fn(async () => {});
  const workspace = { getState: () => ({ captureBlock }) } as unknown as WorkspaceStore;
  render(<WorkspaceProvider store={workspace}><DictationProvider store={store}><Dictation /></DictationProvider></WorkspaceProvider>);
  const emit = async (l: Omit<DictationLine, 'session'> & Record<string, unknown>) => { await act(async () => { listener?.({ session: 1, ...l } as DictationLine); }); };
  return { store, client, emit, captureBlock, later: (ms: number) => { now += ms; } };
}

const shortcut = (type: 'keyDown' | 'keyUp', init: KeyboardEventInit = {}) =>
  fireEvent[type](window, { code: 'KeyD', key: 'd', ctrlKey: true, shiftKey: true, ...init });

describe('Dictation', () => {
  it('held in a note: listens, then the tidied words land at the caret', async () => {
    const s = setup();
    const ed = noteWithCaret();
    shortcut('keyDown');
    await waitFor(() => expect(s.client.start).toHaveBeenCalled());
    expect(screen.getByRole('status', { name: 'Dictation' })).toHaveTextContent('Opening the microphone…');
    await s.emit({ type: 'started' });
    expect(screen.getByRole('status', { name: 'Dictation' })).toHaveTextContent('ListeningLet go to finish');
    await s.emit({ type: 'text', final: true, text: 'ciao a tutti' });
    s.later(1_000);
    // ⌘ let go first: macOS sends no keyup for D while ⌘ is down.
    fireEvent.keyUp(window, { code: 'MetaLeft', key: 'Meta' });
    expect(s.client.stop).toHaveBeenCalled();
    expect(screen.getByRole('status', { name: 'Dictation' })).toHaveTextContent('Writing…');
    await s.emit({ type: 'stopped', seconds: 1 });
    await waitFor(() => expect(ed.getText()).toBe('Ciao a tutti.'));
    expect(screen.queryByRole('status', { name: 'Dictation' })).toBeNull();
  });

  it('Esc drops it and is not passed on', async () => {
    const s = setup();
    noteWithCaret();
    shortcut('keyDown');
    await s.emit({ type: 'started' });
    const behind = vi.fn();
    document.addEventListener('keydown', behind);
    fireEvent.keyDown(window, { key: 'Escape', code: 'Escape' });
    document.removeEventListener('keydown', behind);
    expect(s.client.cancel).toHaveBeenCalled();
    expect(behind).not.toHaveBeenCalled();
    expect(screen.queryByRole('status', { name: 'Dictation' })).toBeNull();
  });

  it('a held key repeating does not start it again', async () => {
    const s = setup();
    noteWithCaret();
    shortcut('keyDown');
    shortcut('keyDown', { repeat: true });
    await waitFor(() => expect(s.client.start).toHaveBeenCalledTimes(1));
  });

  /** Holds the shortcut, says `text`, lets go. */
  async function say(s: ReturnType<typeof setup>, text: string) {
    shortcut('keyDown');
    await s.emit({ type: 'started' });
    await s.emit({ type: 'text', final: true, text });
    s.later(1_000);
    shortcut('keyUp');
    await s.emit({ type: 'stopped', seconds: 1 });
  }

  it('with no caret anywhere the text goes to the Inbox, and says so', async () => {
    const s = setup();
    await say(s, 'call the plumber');
    await waitFor(() => expect(s.captureBlock).toHaveBeenCalledWith('inbox', 'Call the plumber.', null));
    expect(await screen.findByRole('status', { name: 'Dictation' })).toHaveTextContent('Added to the Inbox.');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('status', { name: 'Dictation' })).toBeNull();
  });

  it('in a text field the words are typed at its caret', async () => {
    const s = setup();
    const field = document.createElement('input');
    field.value = 'Groceries';
    document.body.append(field);
    field.focus();
    field.setSelectionRange(9, 9);
    await say(s, 'and the bank');
    await waitFor(() => expect(field.value).toBe('Groceries And the bank.'));
    expect(s.client.tidy).toHaveBeenCalledWith('and the bank', expect.objectContaining({ before: 'Groceries' }));
  });

  it('the editor asks (slash menu, selection): hands-free, and with a selection it edits it', async () => {
    const s = setup();
    const ed = noteWithCaret();
    ed.commands.insertContent('ci vediamo domani');
    ed.commands.selectAll();
    act(() => { ed.view.dom.dispatchEvent(new CustomEvent(DICTATE_EVENT, { bubbles: true })); });
    await waitFor(() => expect(s.client.start).toHaveBeenCalled());
    await s.emit({ type: 'started' });
    expect(screen.getByRole('status', { name: 'Dictation' })).toHaveTextContent('Say how to change the selection');
    await s.emit({ type: 'text', final: true, text: 'in English' });
    // Hands-free: the shortcut ends it.
    shortcut('keyDown');
    expect(s.client.stop).toHaveBeenCalled();
    await s.emit({ type: 'stopped', seconds: 1 });
    await waitFor(() => expect(ed.getText()).toBe('ci vediamo domani (in English)'));
  });

  it('while Settings › Keyboard listens for keys, the shortcut is not dictation', () => {
    const s = setup();
    document.documentElement.dataset.keyCapture = 'dictate';
    shortcut('keyDown');
    delete document.documentElement.dataset.keyCapture;
    expect(s.client.start).not.toHaveBeenCalled();
  });

  it('text the note could not take stays on screen to copy', async () => {
    const s = setup();
    const ed = noteWithCaret();
    shortcut('keyDown');
    await s.emit({ type: 'started' });
    await s.emit({ type: 'text', final: true, text: 'keep this' });
    s.later(1_000);
    shortcut('keyUp');
    ed.destroy();
    await s.emit({ type: 'stopped', seconds: 1 });
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Keep this.'));
    expect(screen.getByRole('button', { name: 'Copy text' })).toBeInTheDocument();
  });
});
