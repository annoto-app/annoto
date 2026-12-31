import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { createTestClient } from '../../../lib/db/testClient';
import { runMigrations } from '../../../lib/db/migrations';
import { createRepos } from '../../../lib/db/index';
import { createWorkspaceStore } from '../../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../../stores/WorkspaceContext';
import { NavProvider } from '../../../stores/NavContext';
import { seekRecording } from '../../../lib/editor/MeetingRecordingNode';
import { primeAttachmentUrl } from './useAttachmentUrl';
import type { Editor } from '@tiptap/core';
import { undoDepth } from '@tiptap/pm/history';
import { DocEditor } from '../DocEditor';

const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const started = new Date(2026, 9, 19, 10, 0, 0).toISOString();

async function renderBlock(attachmentId: string | null | Blob, peaks: number[] | null = null, duration = 180, findable = false) {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  const id = attachmentId instanceof Blob ? await store.getState().saveAttachment(attachmentId, 'Sync.webm') : attachmentId;
  if (id && attachmentId instanceof Blob) primeAttachmentUrl(id, 'blob:recording');
  const doc = {
    type: 'doc',
    content: [{
      type: 'meetingRecording',
      attrs: { recordingId: 'r1', attachmentId: id, title: 'Sync', duration, peaks, startedAt: started, lines: [], summary: null, moments: null },
      content: [p('10:00 You: Hi.'), p('10:01 Others: We start with the release.'), p('10:02 You: Good.')],
    }],
  };
  render(<NavProvider><WorkspaceProvider store={store}><DocEditor objectId="n1" doc={doc} onChange={() => {}} findable={findable} /></WorkspaceProvider></NavProvider>);
  return await screen.findByRole('button', { name: /Transcript/ });
}

const original = { play: HTMLMediaElement.prototype.play };
afterEach(() => { HTMLMediaElement.prototype.play = original.play; vi.unstubAllGlobals(); });

const lit = () => document.querySelector('[aria-current="true"]');
const editorOf = () => (document.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;
const audioReady = () => waitFor(() => expect(document.querySelector('audio')).not.toBeNull());

const bars = () => [...document.querySelectorAll<HTMLElement>('.rec-wave__bar')].map((b) => b.style.height);

describe('MeetingRecordingView', () => {
  it('draws the shape of the sound the recorder saved', async () => {
    primeAttachmentUrl('att-saved', 'blob:recording');
    await renderBlock('att-saved', [0, 0.5, 1]);
    await audioReady();
    expect(bars()).toEqual(['0%', '50%', '100%']);
  });

  it('reads the shape of an older recording from its audio, and writes nothing in the note', async () => {
    vi.stubGlobal('OfflineAudioContext', class { decodeAudioData = async () => ({ getChannelData: () => Float32Array.of(0.2, 0.4) }); });
    await renderBlock(new Blob(['sound'], { type: 'audio/webm' }));
    await waitFor(() => expect(new Set(bars())).toEqual(new Set(['50%', '100%'])));
    expect(bars()).toHaveLength(96);
    expect(editorOf().state.doc.firstChild!.attrs.peaks).toBeNull();
  });

  it('draws a flat line, never a made-up shape, when the audio cannot be read', async () => {
    primeAttachmentUrl('att-unread', 'blob:recording');
    await renderBlock('att-unread');
    await audioReady();
    expect(new Set(bars())).toEqual(new Set(['0%']));
  });

  it('shows how much was heard once it plays, on the waveform and beside the length', async () => {
    primeAttachmentUrl('att-heard', 'blob:recording');
    HTMLMediaElement.prototype.play = async () => {};
    await renderBlock('att-heard', [1, 1, 1, 1]);
    await audioReady();
    const wave = screen.getByRole('slider', { name: 'Seek' });
    expect(wave.style.getPropertyValue('--heard')).toBe('0%');
    expect(screen.getByText('3:00')).toBeInTheDocument();
    fireEvent.keyDown(wave, { key: 'ArrowRight' });
    expect(wave.style.getPropertyValue('--heard')).toBe(`${(5 / 180) * 100}%`);
    expect(screen.getByText('0:05 / 3:00')).toBeInTheDocument();
  });

  it('says only the time heard when the length is not known', async () => {
    primeAttachmentUrl('att-endless', 'blob:recording');
    await renderBlock('att-endless', null, 0);
    await audioReady();
    fireEvent.play(document.querySelector('audio')!);
    expect(await screen.findByRole('button', { name: 'Pause' })).toBeInTheDocument();
    expect(document.querySelector('.audio-note__time')).toHaveTextContent(/^0:00$/);
  });

  it('the transcript is closed until you open it', async () => {
    const toggle = await renderBlock(null);
    expect(toggle).toHaveTextContent('Transcript · 3 turns');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
  });

  it('a moment opens the transcript, lights its turn and plays from there', async () => {
    primeAttachmentUrl('att-seek', 'blob:recording');
    const play = vi.fn(async () => {});
    HTMLMediaElement.prototype.play = play;
    const toggle = await renderBlock('att-seek');
    await audioReady();
    act(() => seekRecording('r1', 65));
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await waitFor(() => expect(play).toHaveBeenCalled());
    expect(document.querySelector('audio')!.currentTime).toBe(65);
    await waitFor(() => expect(lit()).toHaveTextContent('10:01 Others: We start with the release.'));
  });

  it('lighting a turn writes nothing: no save, no undo step, the cursor where it was', async () => {
    await renderBlock(null);
    const editor = editorOf();
    const saved = vi.fn(); // 'update' is what schedules a save
    editor.on('update', saved);
    const before = { doc: editor.state.doc, from: editor.state.selection.from, undo: undoDepth(editor.state) };
    act(() => seekRecording('r1', 125));
    await waitFor(() => expect(lit()).toHaveTextContent('10:02 You: Good.'));
    expect(editor.state.doc).toBe(before.doc);
    expect(editor.state.selection.from).toBe(before.from);
    expect(undoDepth(editor.state)).toBe(before.undo);
    expect(saved).not.toHaveBeenCalled();
  });

  it('a turn time is a button that plays from there', async () => {
    primeAttachmentUrl('att-time', 'blob:recording');
    const play = vi.fn(async () => {});
    HTMLMediaElement.prototype.play = play;
    const toggle = await renderBlock('att-time');
    await audioReady();
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole('button', { name: 'Play from 10:02, You' }));
    await waitFor(() => expect(play).toHaveBeenCalled());
    expect(document.querySelector('audio')!.currentTime).toBe(120);
  });

  it('the times are one stop for Tab, on the first turn, also after that turn is deleted', async () => {
    fireEvent.click(await renderBlock(null));
    const stops = () => screen.getAllByRole('button', { name: /^Play from/ }).map((b) => (b as HTMLButtonElement).tabIndex);
    expect(stops()).toEqual([0, -1, -1]);
    const editor = editorOf();
    act(() => { editor.view.dispatch(editor.state.tr.delete(1, 1 + editor.state.doc.firstChild!.firstChild!.nodeSize)); });
    expect(stops()).toEqual([0, -1]);
  });

  it('scrolling by hand stops the following, and Back to now resumes it', async () => {
    const toggle = await renderBlock(null);
    fireEvent.click(toggle);
    act(() => seekRecording('r1', 65));
    await waitFor(() => expect(lit()).not.toBeNull());
    expect(screen.queryByRole('button', { name: 'Back to now' })).toBeNull();
    fireEvent.wheel(document.querySelector('.rec-block__body')!);
    fireEvent.click(screen.getByRole('button', { name: 'Back to now' }));
    expect(screen.queryByRole('button', { name: 'Back to now' })).toBeNull();
  });

  it('words found in a closed transcript open it, and the audio does not scroll them away', async () => {
    const toggle = await renderBlock(null, null, 180, true);
    act(() => seekRecording('r1', 0)); // being heard: the transcript follows
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.keyDown(window, { key: 'f', code: 'KeyF', ctrlKey: true });
    fireEvent.change(await screen.findByRole('textbox', { name: 'Find in page' }), { target: { value: 'release' } });
    expect(await screen.findByText('1 of 1')).toBeInTheDocument();
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Back to now' })).toBeInTheDocument();
  });

  it('the cursor never sits in a closed transcript: reaching it opens it, closing it moves the cursor out', async () => {
    const toggle = await renderBlock(null);
    const editor = (document.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;
    const inside = () => { const { from } = editor.state.selection; return from > 0 && from < editor.state.doc.firstChild!.nodeSize; };
    act(() => { editor.commands.setTextSelection(3); });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(inside()).toBe(false);
  });
});
