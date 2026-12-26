import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import type { SqlClient } from '../../lib/db/SqlClient';
import type { ProseMirrorJSON } from '../../types/domain';
import { VersionHistory } from './VersionHistory';
import { closeVersionHistory, openVersionHistory } from './historyStore';
import { Toaster } from '../toast/Toaster';
import { useToasts } from '../toast/toastStore';

const p = (text: string): ProseMirrorJSON => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const doc = (...lines: string[]): ProseMirrorJSON => ({ type: 'doc', content: lines.map(p) });

const storedDoc = async (db: SqlClient, id: string) =>
  JSON.parse((await db.select<{ doc: string }>('SELECT doc FROM object_docs WHERE object_id = ?', [id]))[0].doc) as ProseMirrorJSON;

/** A note with one kept version ('Ship the beta on Friday' / 'Old idea') under its current doc. */
async function setup({ versions = true } = {}) {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  await store.getState().loadObjects();
  const id = await store.getState().createObject(pageTypeId, 'Harbor launch plan');
  if (versions) {
    await repos.objectDocs.save(id, doc('Ship the beta on Friday', 'Old idea'));
    await repos.objectDocs.save(id, doc('Ship the release on Monday', 'Next steps'), 'merge');
  } else {
    await repos.objectDocs.save(id, doc('Only now'));
  }
  render(
    <WorkspaceProvider store={store}>
      <VersionHistory />
      <Toaster />
    </WorkspaceProvider>,
  );
  act(() => openVersionHistory(id));
  return { db, store, id };
}

afterEach(() => {
  act(() => {
    closeVersionHistory();
    useToasts.setState({ toasts: [] });
  });
  Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
});

describe('VersionHistory', () => {
  it('lists the current version and the kept ones, and shows what changed since the newest', async () => {
    await setup();
    const dialog = await screen.findByRole('dialog', { name: 'Version history' });
    expect(within(dialog).getByText('Harbor launch plan')).toBeInTheDocument();
    // The current version is listed at once; the kept ones once they are read.
    await within(dialog).findByRole('option', { name: /Before a sync merge/ });
    const options = within(dialog).getAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual(['NowCurrent version', expect.stringMatching(/This deviceBefore a sync merge$/)]);
    expect(options[1]).toHaveAttribute('aria-selected', 'true');

    const preview = within(dialog).getByRole('region', { name: 'Preview' });
    await waitFor(() => expect(within(preview).getByText('release').tagName).toBe('INS'));
    expect(within(preview).getByText('beta').tagName).toBe('DEL');
    expect(within(preview).getByText('Old idea').closest('.vh-line')).toHaveClass('vh-line--removed');
    expect(within(preview).getByText('Next steps').closest('.vh-line')).toHaveClass('vh-line--added');
    expect(within(dialog).getByText("Versions stay on this device. They don't sync.")).toBeInTheDocument();
  });

  it('shows the version as it was, and the current one, with Up and Down', async () => {
    await setup();
    const dialog = await screen.findByRole('dialog', { name: 'Version history' });
    const preview = within(dialog).getByRole('region', { name: 'Preview' });
    await within(preview).findByText('beta');
    fireEvent.click(within(dialog).getByRole('tab', { name: 'This version' }));
    expect(within(preview).getByText('Ship the beta on Friday')).toBeInTheDocument();
    expect(within(preview).queryByText('Next steps')).toBeNull();

    fireEvent.keyDown(window, { key: 'ArrowUp' });
    expect(within(dialog).getByRole('option', { name: /Current version/ })).toHaveAttribute('aria-selected', 'true');
    expect(within(preview).getByText('Ship the release on Monday')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Restore this version' })).toBeNull(); // nothing to restore
  });

  it('Restore puts the version back, closes, and offers Undo, which puts the note back as it was', async () => {
    const { db, id } = await setup();
    const dialog = await screen.findByRole('dialog', { name: 'Version history' });
    await within(dialog).findByText('beta');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Restore this version' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await storedDoc(db, id)).toEqual(doc('Ship the beta on Friday', 'Old idea'));
    const toast = (await screen.findByText(/Restored the version from/)).closest('.an-toast') as HTMLElement;

    fireEvent.click(within(toast).getByRole('button', { name: 'Undo' }));
    await waitFor(async () => expect(await storedDoc(db, id)).toEqual(doc('Ship the release on Monday', 'Next steps')));
    expect(useToasts.getState().toasts).toEqual([]);
  });

  it('Copy text puts the version on the clipboard as Markdown', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await setup();
    const dialog = await screen.findByRole('dialog', { name: 'Version history' });
    await within(dialog).findByText('beta');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Copy text' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Ship the beta on Friday\n\nOld idea'));
    expect(await within(dialog).findByText('Copied')).toBeInTheDocument();
  });

  it('says when there are no earlier versions yet', async () => {
    await setup({ versions: false });
    const dialog = await screen.findByRole('dialog', { name: 'Version history' });
    expect(await within(dialog).findByText(/No earlier versions yet/)).toBeInTheDocument();
    expect(within(dialog).getByText('Only now')).toBeInTheDocument();
  });

  it('closes with Escape', async () => {
    await setup();
    const dialog = await screen.findByRole('dialog', { name: 'Version history' });
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});
