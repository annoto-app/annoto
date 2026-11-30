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

const original = { play: HTMLMediaElement.prototype.play, scroll: Element.prototype.scrollIntoView };
afterEach(() => {
  HTMLMediaElement.prototype.play = original.play;
  Element.prototype.scrollIntoView = original.scroll;
});

describe('MeetingRecordingView', () => {
  it('the transcript is closed until you open it', async () => {
    const toggle = await renderBlock(null);
    expect(toggle).toHaveTextContent('Transcript · 3 turns');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
  });

  it('a moment opens the transcript at its turn and plays from there', async () => {
    primeAttachmentUrl('att-seek', 'blob:recording');
    const play = vi.fn(async () => {});
    HTMLMediaElement.prototype.play = play;
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    const toggle = await renderBlock('att-seek');
    await waitFor(() => expect(document.querySelector('audio')).not.toBeNull());
    act(() => seekRecording('r1', 65));
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await waitFor(() => expect(play).toHaveBeenCalled());
    expect(document.querySelector('audio')!.currentTime).toBe(65);
    expect(scrolled.mock.contexts.at(-1)).toHaveTextContent('10:01 Others: We start with the release.');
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
