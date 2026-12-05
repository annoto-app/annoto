import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import type { AnnotoObject } from '../../types/domain';
import { ConvertTypeDialog } from './ConvertTypeDialog';

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  const bookType = await store.getState().createType({ name: 'Book' });
  await store.getState().updateType(bookType, { properties: [{ id: 'b1', name: 'Author', kind: 'text' }] });
  const noteType = await store.getState().createType({ name: 'Note' });
  await store.getState().updateType(noteType, { properties: [{ id: 'n1', name: 'Author', kind: 'text' }] });
  await store.getState().loadObjectTypes();
  const id = await store.getState().createObject(bookType);
  await store.getState().setPropertyValue(id, 'b1', 'Asimov');
  return { store, bookType, noteType, id };
}

function active(store: Awaited<ReturnType<typeof setup>>['store'], id: string): AnnotoObject {
  return store.getState().objects.find((o) => o.id === id)!;
}

describe('ConvertTypeDialog', () => {
  it('excludes the current type, converts with the defaulted mapping', async () => {
    const { store, noteType, id } = await setup();
    render(
      <WorkspaceProvider store={store}>
        <ConvertTypeDialog object={active(store, id)} onClose={() => {}} />
      </WorkspaceProvider>,
    );
    expect(screen.queryByRole('option', { name: 'Book' })).toBeNull();
    // Daily Note is never a valid conversion target (would break the ISO day key)
    expect(screen.queryByRole('option', { name: 'Daily Note' })).toBeNull();

    fireEvent.change(screen.getByLabelText('Target type'), { target: { value: noteType } });
    expect(screen.getByLabelText('Source for Author')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^convert$/i }));
    await waitFor(() => expect(active(store, id).typeId).toBe(noteType));
    expect(active(store, id).properties).toEqual({ n1: 'Asimov' });
  });

  it('fades out before closing: Close marks it closing, then calls onClose once', async () => {
    const { store, id } = await setup();
    const onClose = vi.fn();
    render(
      <WorkspaceProvider store={store}>
        <ConvertTypeDialog object={active(store, id)} onClose={onClose} />
      </WorkspaceProvider>,
    );
    fireEvent.pointerDown(window); // a click, not a key: it fades
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.getByRole('dialog').parentElement).toHaveAttribute('data-closing');
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Close' })); // a second request is ignored
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 200));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
