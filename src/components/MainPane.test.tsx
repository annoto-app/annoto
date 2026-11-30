import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { createTestClient } from '../lib/db/testClient';
import { runMigrations } from '../lib/db/migrations';
import { createRepos } from '../lib/db/index';
import { createWorkspaceStore } from '../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../stores/WorkspaceContext';
import { NavProvider } from '../stores/NavContext';
import { MainPane } from './MainPane';

async function freshStore() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjects();
  await store.getState().loadObjectTypes();
  return store;
}

describe('MainPane', () => {
  it('renders the object pane when nav target is object', async () => {
    const store = await freshStore();
    await store.getState().createPage();
    const objectId = store.getState().objects[0].id;
    render(
      <NavProvider initial={{ kind: 'object', objectId }}>
        <WorkspaceProvider store={store}><MainPane /></WorkspaceProvider>
      </NavProvider>,
    );
    expect(screen.getByRole('main', { name: /object/i })).toBeInTheDocument();
  });

  it('renders the calendar view when nav target is calendar', async () => {
    const store = await freshStore();
    render(
      <NavProvider initial={{ kind: 'calendar' }}>
        <WorkspaceProvider store={store}><MainPane /></WorkspaceProvider>
      </NavProvider>,
    );
    expect(screen.getByRole('main', { name: /calendar/i })).toBeInTheDocument();
  });

  it('renders the day view when nav target is day', async () => {
    const store = await freshStore();
    render(
      <NavProvider initial={{ kind: 'day', date: '2026-06-07' }}>
        <WorkspaceProvider store={store}><MainPane /></WorkspaceProvider>
      </NavProvider>,
    );
    expect(screen.getByRole('main', { name: /day/i })).toBeInTheDocument();
  });

  it('re-routes an object target pointing at a daily note to the day view (one canonical surface)', async () => {
    const store = await freshStore();
    await store.getState().ensureDaily('2026-06-07');
    const daily = store.getState().objects.find((o) => o.title === '2026-06-07')!;
    render(
      <NavProvider initial={{ kind: 'object', objectId: daily.id }}>
        <WorkspaceProvider store={store}><MainPane /></WorkspaceProvider>
      </NavProvider>,
    );
    expect(screen.getByRole('main', { name: /day/i })).toBeInTheDocument();
    expect(screen.queryByRole('main', { name: /object/i })).toBeNull();
  });

  it('renders the tag view when nav target is tag', async () => {
    const store = await freshStore();
    await store.getState().createPage();
    const objectId = store.getState().objects[0].id;
    await store.getState().addTag(objectId, 'x');
    const tagId = (await store.getState().getObjectTags(objectId))[0].id;
    render(
      <NavProvider initial={{ kind: 'tag', tagId }}>
        <WorkspaceProvider store={store}><MainPane /></WorkspaceProvider>
      </NavProvider>,
    );
    expect(screen.getByRole('main', { name: /tag/i })).toBeInTheDocument();
  });

  it('routes a collection target through the unified collection view', async () => {
    const store = await freshStore();
    const defId = await store.getState().createCollectionDef('Q');
    render(
      <NavProvider initial={{ kind: 'collection', collectionId: defId }}>
        <WorkspaceProvider store={store}><MainPane /></WorkspaceProvider>
      </NavProvider>,
    );
    expect(screen.getByRole('main', { name: /collection/i })).toBeInTheDocument();
    expect(screen.getByDisplayValue('Q')).toBeInTheDocument();
  });

  it('routes an inbox target to the dedicated triage surface (spec §3.6.1)', async () => {
    const store = await freshStore();
    render(
      <NavProvider initial={{ kind: 'inbox' }}>
        <WorkspaceProvider store={store}><MainPane /></WorkspaceProvider>
      </NavProvider>,
    );
    expect(screen.getByRole('main', { name: /inbox/i })).toBeInTheDocument();
    expect(screen.getByLabelText('Quick capture')).toBeInTheDocument();
  });
});
