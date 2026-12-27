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

async function renderBlock(attachmentId: string | null) {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  const doc = {
    type: 'doc',
    content: [{
      type: 'meetingRecording',
      attrs: { recordingId: 'r1', attachmentId, title: 'Sync', duration: 180, startedAt: started, lines: [], summary: null, moments: null },
      content: [p('10:00 You: Hi.'), p('10:01 Others: We start with the release.'), p('10:02 You: Good.')],
    }],
  };
  render(<NavProvider><WorkspaceProvider store={store}><DocEditor objectId="n1" doc={doc} onChange={() => {}} /></WorkspaceProvider></NavProvider>);
  return await screen.findByRole('button', { name: /Transcript/ });
}

const original = { play: HTMLMediaElement.prototype.play };
afterEach(() => { HTMLMediaElement.prototype.play = original.play; });

const lit = () => document.querySelector('[aria-current="true"]');
const editorOf = () => (document.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;
const audioReady = () => waitFor(() => expect(document.querySelector('audio')).not.toBeNull());

describe('MeetingRecordingView', () => {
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
