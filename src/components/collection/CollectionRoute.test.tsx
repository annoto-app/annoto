import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore, type WorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider } from '../../stores/NavContext';
import { CollectionRoute } from './CollectionRoute';

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  await store.getState().loadObjects();
  await store.getState().loadTags();
  await store.getState().loadTasks();
  await store.getState().loadCollectionDefs();
  return store;
}

function renderRoute(store: WorkspaceStore, defId: string) {
  return render(
    <WorkspaceProvider store={store}>
      <NavProvider>
        <CollectionRoute defId={defId} />
      </NavProvider>
    </WorkspaceProvider>,
  );
}

describe('CollectionRoute', () => {
  it('renders the unified view for a seeded def id', async () => {
    const store = await setup();
    renderRoute(store, 'inbox');
    expect(screen.getByRole('main', { name: /collection/i })).toBeInTheDocument();
    // Annoto's own page: its name is not a field.
    expect(document.querySelector('.app-crumb-cur')).toHaveTextContent('Inbox');
  });

  it('shows a graceful empty state when the def id is unknown', async () => {
    const store = await setup();
    renderRoute(store, 'q:does-not-exist');
    expect(screen.getByText('Collection not found')).toBeInTheDocument();
  });
});
