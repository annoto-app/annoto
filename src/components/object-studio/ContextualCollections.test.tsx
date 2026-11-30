import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { TypesStudio } from './ObjectStudio';

async function renderStudio() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  await store.getState().loadCollectionDefs();
  render(
    <WorkspaceProvider store={store}>
      <TypesStudio />
    </WorkspaceProvider>,
  );
  return store;
}

function selectPage(store: Awaited<ReturnType<typeof renderStudio>>) {
  const pageType = store.getState().objectTypes.find((t) => t.name === 'Page')!;
  fireEvent.click(screen.getByRole('button', { name: pageType.name }));
  return pageType;
}

describe('ObjectStudio — ContextualCollections panel', () => {
  it('shows the Contextual collections heading when a real type is selected', async () => {
    const store = await renderStudio();
    selectPage(store);
    await waitFor(() => expect(screen.getByText('Contextual collections')).toBeInTheDocument());
  });

  it('shows "+ New contextual collection" button when a type is selected', async () => {
    const store = await renderStudio();
    selectPage(store);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /new contextual collection/i })).toBeInTheDocument(),
    );
  });

  it('does NOT show the heading when no type is selected', async () => {
    await renderStudio();
    expect(screen.queryByText('Contextual collections')).toBeNull();
  });

  it('creating a contextual collection saves it owner-scoped and opens the FilterBuilder', async () => {
    const store = await renderStudio();
    const pageType = selectPage(store);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /new contextual collection/i })).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByRole('button', { name: /new contextual collection/i }));

    // Appears in the list and the editor (FilterBuilder scope bar + name input) opens
    await waitFor(() => expect(screen.getByText('New collection')).toBeInTheDocument());
    expect(screen.getByLabelText('Collection name')).toBeInTheDocument();
    expect(screen.getByText(/match/i)).toBeInTheDocument(); // GroupNode header

    // Stored owner-scoped under Page, and NOT in the top-level sidebar list
    const owned = await store.getState().getContextualDefs(pageType.id);
    expect(owned.map((d) => d.name)).toContain('New collection');
    expect(store.getState().collectionDefs.map((d) => d.name)).not.toContain('New collection');
  });

  it('renames the contextual collection via the name input', async () => {
    const store = await renderStudio();
    const pageType = selectPage(store);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /new contextual collection/i })).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole('button', { name: /new contextual collection/i }));
    await waitFor(() => expect(screen.getByLabelText('Collection name')).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText('Collection name'), { target: { value: 'My contextual coll' } });

    await waitFor(async () => {
      const owned = await store.getState().getContextualDefs(pageType.id);
      expect(owned.map((d) => d.name)).toContain('My contextual coll');
    });
  });

  it('delete removes the contextual collection', async () => {
    const store = await renderStudio();
    selectPage(store);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /new contextual collection/i })).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole('button', { name: /new contextual collection/i }));
    await waitFor(() => expect(screen.getByText('New collection')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /delete/i }));

    await waitFor(() => expect(screen.queryByText('New collection')).toBeNull());
  });
});
