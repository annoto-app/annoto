// The banner over a note whose doc or properties met another device's edit (plan 3, Task 7).
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { addConflict } from '../../lib/sync/rows';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { SyncControllerContext } from '../../stores/syncController';
import type { SyncController } from '../../lib/sync/lock';
import { ConflictBanner } from './ConflictBanner';

const OTHER = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'The phone wrote this' }] }] };

async function noteWithConflict() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const note = await repos.objects.create({ typeId: pageTypeId, title: 'Plan' });
  await addConflict(db, { id: 'c1', tbl: 'object_docs', pk: JSON.stringify([note.id]), kind: 'doc', payload: JSON.stringify(OTHER), device: 'phone-1234567' }, 't1');
  await db.execute('DELETE FROM sync_dirty');
  const store = createWorkspaceStore(repos, pageTypeId);
  return { db, store, noteId: note.id };
}

describe('ConflictBanner', () => {
  it('says the note met another edit, shows the other version read-only, and Done removes it everywhere', async () => {
    const { db, store, noteId } = await noteWithConflict();
    render(<WorkspaceProvider store={store}><ConflictBanner objectId={noteId} /></WorkspaceProvider>);

    expect(await screen.findByText(/changed in two places at once/)).toHaveTextContent('another device (phone-)');
    fireEvent.click(screen.getByRole('button', { name: 'Show the other version' }));
    expect(screen.getByText('The phone wrote this')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByText(/changed in two places at once/)).not.toBeInTheDocument());
    expect(await db.select('SELECT * FROM sync_conflicts')).toEqual([]);
    expect(await db.select("SELECT * FROM sync_dirty WHERE tbl = 'sync_conflicts'")).toHaveLength(1);
  });

  it('shows nothing for a note without a kept version', async () => {
    const { store } = await noteWithConflict();
    const { container } = render(<WorkspaceProvider store={store}><ConflictBanner objectId="another-note" /></WorkspaceProvider>);
    await new Promise((r) => setTimeout(r, 20));
    expect(container).toBeEmptyDOMElement();
  });

  it('a properties conflict shows the values kept, by name', async () => {
    const { db, store, noteId } = await noteWithConflict();
    await db.execute('DELETE FROM sync_conflicts');
    const lost = JSON.stringify([{ column: 'title', lost: 'Plan B' }]);
    await addConflict(db, { id: 'c2', tbl: 'objects', pk: JSON.stringify([noteId]), kind: 'field', payload: lost, device: 'phone-1234567' }, 't2');
    render(<WorkspaceProvider store={store}><ConflictBanner objectId={noteId} /></WorkspaceProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Show the other values' }));
    expect(screen.getByText('title')).toBeInTheDocument();
    expect(screen.getByText('Plan B')).toBeInTheDocument();
  });

  describe('over a note an edit kept after a delete', () => {
    async function keptNote(deletedOn: string) {
      const { db, store, noteId } = await noteWithConflict();
      await db.execute('DELETE FROM sync_conflicts');
      const pk = JSON.stringify([noteId]);
      await addConflict(db, { id: `kept:${noteId}`, tbl: 'objects', pk, kind: 'kept', payload: JSON.stringify({ deletedOn }), device: 'phone-1234567' }, 't3');
      await db.execute('DELETE FROM sync_dirty');
      return { db, store, noteId };
    }
    /** As this device runs sync, under `deviceId`. */
    const asDevice = (deviceId: string) => ({ deviceId }) as unknown as SyncController;

    it('says another device deleted it, and Move to Trash deletes it again and removes the notice everywhere', async () => {
      const { db, store, noteId } = await keptNote('tablet-7654321');
      render(<WorkspaceProvider store={store}><ConflictBanner objectId={noteId} /></WorkspaceProvider>);

      expect(await screen.findByText(/Another device deleted this note while it was being edited/)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Show the other/ })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Move to Trash' }));

      await waitFor(() => expect(store.getState().trash.map((e) => e.id)).toEqual([noteId]));
      expect(await db.select('SELECT * FROM sync_conflicts')).toEqual([]);
      expect(await db.select("SELECT * FROM sync_dirty WHERE tbl = 'sync_conflicts'")).toHaveLength(1);
    });

    it('on the device that deleted it, says so', async () => {
      const { store, noteId } = await keptNote('mac-1');
      render(
        <SyncControllerContext.Provider value={asDevice('mac-1')}>
          <WorkspaceProvider store={store}><ConflictBanner objectId={noteId} /></WorkspaceProvider>
        </SyncControllerContext.Provider>,
      );
      expect(await screen.findByText(/You deleted this note here while another device was editing it/)).toBeInTheDocument();
    });

    it('Done removes the notice and keeps the note', async () => {
      const { db, store, noteId } = await keptNote('tablet-7654321');
      render(<WorkspaceProvider store={store}><ConflictBanner objectId={noteId} /></WorkspaceProvider>);
      fireEvent.click(await screen.findByRole('button', { name: 'Done' }));
      await waitFor(() => expect(screen.queryByText(/Annoto kept it/)).not.toBeInTheDocument());
      expect(await db.select('SELECT * FROM sync_conflicts')).toEqual([]);
      expect(await db.select('SELECT id FROM objects WHERE id = ?', [noteId])).toHaveLength(1);
    });
  });

  it('shows nothing for a kind a newer Annoto writes', async () => {
    const { db, store, noteId } = await noteWithConflict();
    await db.execute("UPDATE sync_conflicts SET kind = 'merged-later'");
    const { container } = render(<WorkspaceProvider store={store}><ConflictBanner objectId={noteId} /></WorkspaceProvider>);
    await new Promise((r) => setTimeout(r, 20));
    expect(container).toBeEmptyDOMElement();
  });
});
