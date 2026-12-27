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
async function setup({ versions = true, beforeOpen }: { versions?: boolean; beforeOpen?: (db: SqlClient) => Promise<void> } = {}) {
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
  await beforeOpen?.(db);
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
  it('shows the newest version and what changed since, on a timeline that ends at Now', async () => {
    await setup();
    const dialog = await screen.findByRole('dialog', { name: 'Version history' });
    expect(within(dialog).getByText('Harbor launch plan')).toBeInTheDocument();
    const slider = await within(dialog).findByRole('slider', { name: 'Note version' });
    expect(slider).toHaveAttribute('aria-valuenow', '0');
    expect(slider).toHaveAttribute('aria-valuemax', '1');
    expect(slider).toHaveAttribute('aria-valuetext', expect.stringMatching(/^Today, .+, the oldest version$/));
    await waitFor(() => expect(slider).toHaveFocus());

    const preview = within(dialog).getByRole('region', { name: 'Preview' });
    await waitFor(() => expect(within(preview).getByText('release').tagName).toBe('INS'));
    expect(within(preview).getByText('beta').tagName).toBe('DEL');
    expect(within(preview).getByText('Old idea').closest('.vh-line')).toHaveClass('vh-line--removed');
    expect(within(preview).getByText('Next steps').closest('.vh-line')).toHaveClass('vh-line--added');
    expect(within(dialog).getByText("Versions stay on this device. They don't sync.")).toBeInTheDocument();
  });

  it('shows the version as it was, and goes to Now and back with the keys', async () => {
    await setup();
    const dialog = await screen.findByRole('dialog', { name: 'Version history' });
    const preview = within(dialog).getByRole('region', { name: 'Preview' });
    await within(preview).findByText('beta');
    fireEvent.click(within(dialog).getByRole('tab', { name: 'This version' }));
    expect(within(preview).getByText('Ship the beta on Friday')).toBeInTheDocument();
    expect(within(preview).queryByText('Next steps')).toBeNull();

    const slider = within(dialog).getByRole('slider');
    fireEvent.keyDown(slider, { key: 'ArrowRight' });
    expect(slider).toHaveAttribute('aria-valuenow', '1');
    await waitFor(() => expect(slider.getAttribute('aria-valuetext')).toBe('Now, the note as it is, 4 words added, 4 removed'));
    expect(within(preview).getByText('Ship the release on Monday')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Restore this version' })).toBeDisabled(); // nothing to restore
    fireEvent.keyDown(slider, { key: 'Home' });
    expect(within(preview).getByText('Ship the beta on Friday')).toBeInTheDocument();
    fireEvent.keyDown(slider, { key: 'End' });
    expect(slider).toHaveAttribute('aria-valuenow', '1');
  });

  it('All versions lists them by day, with device and reason, and goes to the one picked', async () => {
    await setup();
    const dialog = await screen.findByRole('dialog', { name: 'Version history' });
    const slider = await within(dialog).findByRole('slider');
    fireEvent.keyDown(slider, { key: 'End' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'All versions' }));
    const list = screen.getByRole('listbox', { name: 'Versions' });
    expect(within(list).getByRole('group', { name: 'Today' })).toBeInTheDocument();
    expect(within(list).getAllByRole('option').map((o) => o.textContent)).toEqual(['NowCurrent version', expect.stringMatching(/This deviceBefore a sync merge$/)]);
    expect(within(list).getByRole('option', { name: /Current version/ })).toHaveFocus();

    fireEvent.keyDown(list, { key: 'ArrowDown' });
    fireEvent.click(document.activeElement as HTMLElement);
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(slider).toHaveAttribute('aria-valuenow', '0');
    expect(slider).toHaveFocus();
  });

  it('Escape in the list closes the list, not the history', async () => {
    await setup();
    const dialog = await screen.findByRole('dialog', { name: 'Version history' });
    fireEvent.click(await within(dialog).findByRole('button', { name: 'All versions' }));
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Version history' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'All versions' })).toHaveFocus();
  });

  it('a click or drag along the timeline picks the nearest version', async () => {
    await setup();
    const dialog = await screen.findByRole('dialog', { name: 'Version history' });
    const slider = await within(dialog).findByRole('slider');
    slider.getBoundingClientRect = () => ({ left: 0, width: 216 }) as DOMRect;
    const at = (type: 'pointerDown' | 'pointerMove', clientX: number) =>
      fireEvent(slider, Object.assign(new MouseEvent(type.toLowerCase(), { bubbles: true, button: 0, clientX }), { pointerId: 1 }));
    at('pointerDown', 200);
    expect(slider).toHaveAttribute('aria-valuenow', '1');
    at('pointerMove', 10);
    expect(slider).toHaveAttribute('aria-valuenow', '0');
  });

  it("says when a version can't be read, and offers nothing to do with it", async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await setup({ beforeOpen: (db) => db.execute("UPDATE doc_versions SET codec = 'zip'").then(() => {}) });
    const dialog = await screen.findByRole('dialog', { name: 'Version history' });
    expect(await within(dialog).findByText("This version can't be read.")).toBeInTheDocument();
    expect(within(dialog).getByRole('slider')).toHaveAttribute('aria-valuetext', expect.stringMatching(/can't be read$/));
    expect(within(dialog).getByRole('button', { name: 'Restore this version' })).toBeDisabled();
    warn.mockRestore();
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
    expect(await within(dialog).findByText('Only now')).toBeInTheDocument();
    expect(within(dialog).queryByRole('slider')).toBeNull();
  });

  it('closes with Escape', async () => {
    await setup();
    const dialog = await screen.findByRole('dialog', { name: 'Version history' });
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});
