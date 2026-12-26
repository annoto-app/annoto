import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider } from '../../stores/NavContext';
import { resetKeys, setKeys } from '../../lib/keymap/keymap';
import { Toaster } from '../toast/Toaster';
import { useToasts } from '../toast/toastStore';
import { InboxRow } from '../sidebar/InboxRow';
import { InboxView } from './InboxView';

const opened = vi.hoisted(() => vi.fn());
vi.mock('../../lib/openExternal', () => ({ openExternal: opened }));

const LINK = 'https://www.example.com/article-on-calm-software';

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const page = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!;
  const store = createWorkspaceStore(repos, page.id);
  await store.getState().loadObjects();
  await store.getState().loadObjectTypes();
  await store.getState().loadInbox();
  render(
    <NavProvider>
      <WorkspaceProvider store={store}><InboxRow /><InboxView /><Toaster /></WorkspaceProvider>
    </NavProvider>,
  );
  return { store, repos };
}

/** What a drag carries: files, or a link (jsdom has no DataTransfer). */
const carrying = (files: File[], uriList = '') => ({
  dataTransfer: { types: files.length ? ['Files'] : ['text/uri-list'], files, dropEffect: 'none', getData: (t: string) => (t === 'text/uri-list' ? uriList : '') },
});
const row = () => screen.getByRole('button', { name: 'Inbox' }).parentElement!;

describe('Inbox: capturing', () => {
  beforeEach(() => { useToasts.setState({ toasts: [] }); resetKeys(); opened.mockClear(); });

  it('shows the key that reaches the field, the one set in Settings, and ↵ once there are words', async () => {
    setKeys('inboxCapture', 'KeyB');
    await setup();
    const field = screen.getByRole('textbox', { name: 'Quick capture' });
    const box = field.closest<HTMLElement>('.an-input-wrap')!;
    expect(field).toHaveAttribute('placeholder', 'Capture a thought…');
    expect(within(box).getByText('B')).toBeInTheDocument();
    fireEvent.change(field, { target: { value: 'Look into standing desks' } });
    expect(within(box).queryByText('B')).not.toBeInTheDocument();
    expect(within(box).getByText('↵')).toBeInTheDocument();
  });

  it('shows a captured link as its site, opens it in the browser, and keeps it as a link in its page', async () => {
    const { store, repos } = await setup();
    await store.getState().captureToInbox(LINK);
    const link = await screen.findByRole('link', { name: 'example.com/article-on-calm-software' });
    expect(screen.getByText(/· Link$/)).toBeInTheDocument();
    fireEvent.click(link);
    expect(opened).toHaveBeenCalledWith(LINK);
    const doc = await repos.objectDocs.get(store.getState().inboxObjects[0].id);
    expect(doc?.content?.[0].content?.[0]).toMatchObject({ text: LINK, marks: [{ type: 'link', attrs: { href: LINK } }] });
  });

  it('takes a link dropped on Inbox in the sidebar', async () => {
    const { store } = await setup();
    const drag = carrying([], `# a comment\r\n${LINK}`);
    fireEvent.dragOver(row(), drag);
    expect(drag.dataTransfer.dropEffect).toBe('copy');
    expect(row()).toHaveClass('drag-over');
    fireEvent.drop(row(), drag);
    expect(row()).not.toHaveClass('drag-over');
    await waitFor(() => expect(store.getState().inboxObjects.map((o) => o.title)).toEqual([LINK]));
    expect(await screen.findByText(`Added “${LINK}” to the Inbox`)).toBeInTheDocument();
  });

  it('takes images dropped on the page, and says which file it cannot keep', async () => {
    const { store, repos } = await setup();
    const files = [new File(['x'], 'sketch.png', { type: 'image/png' }), new File(['x'], 'report.pdf', { type: 'application/pdf' })];
    fireEvent.drop(document.querySelector('.ibx')!, carrying(files));
    expect(await screen.findByText('Added “sketch.png” to the Inbox')).toBeInTheDocument();
    expect(screen.getByText(/^Couldn't add “report.pdf”\. Only images, audio files and web links/)).toBeInTheDocument();
    const [only] = store.getState().inboxObjects;
    expect(only.title).toBe('sketch.png');
    expect(screen.getByText(/· Image$/)).toBeInTheDocument();
    const image = (await repos.objectDocs.get(only.id))?.content?.[0];
    expect(image?.type).toBe('image');
    expect(image?.attrs?.attachmentId).toBeTruthy();
  });

  it('leaves a drag of anything else alone', async () => {
    await setup();
    const words = { dataTransfer: { types: ['text/plain'], files: [], dropEffect: 'none', getData: () => 'o1' } };
    fireEvent.dragOver(row(), words);
    expect(row()).not.toHaveClass('drag-over');
    expect(words.dataTransfer.dropEffect).toBe('none');
  });
});
