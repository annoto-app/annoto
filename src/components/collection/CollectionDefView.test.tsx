import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore, type WorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider } from '../../stores/NavContext';
import { CollectionDefView } from './CollectionDefView';
import type { CollectionDef } from '../../lib/collections/types';

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  const a = await store.getState().createObject(pageTypeId);
  await store.getState().renameObject(a, 'Alpha');
  const b = await store.getState().createObject(pageTypeId);
  await store.getState().renameObject(b, 'Beta');
  await store.getState().loadObjects();
  await store.getState().loadTags();
  await store.getState().loadTasks();
  const def = await repos.collectionDefs.create({
    name: 'My Pages',
    icon: 'file-text',
    color: 'blue',
    source: { entity: 'object', typeIds: [pageTypeId] },
    filter: { id: 'g', op: 'and', rules: [] },
    views: [
      { id: 'v-list', name: 'List', surface: 'list' },
      { id: 'v-table', name: 'Table', surface: 'table' },
    ],
  });
  return { db, repos, store, def, pageTypeId };
}

function renderView(store: WorkspaceStore, def: CollectionDef) {
  return render(
    <WorkspaceProvider store={store}>
      <NavProvider>
        <CollectionDefView def={def} />
      </NavProvider>
    </WorkspaceProvider>,
  );
}

describe('CollectionDefView', () => {
  it('renders the collection name, count, and matching rows', async () => {
    const { store, def } = await setup();
    const { container } = renderView(store, def);
    expect(screen.getByDisplayValue('My Pages')).toBeTruthy();
    expect(container.querySelector('.app-count')?.textContent).toBe('2');
    expect(screen.getByText('Alpha')).toBeTruthy();
    expect(screen.getByText('Beta')).toBeTruthy();
  });

  it('shows one tab per view and switches the active surface', async () => {
    const { store, def } = await setup();
    const { container } = renderView(store, def);
    expect(screen.getByRole('tab', { name: /list/i })).toBeTruthy();
    const tableTab = screen.getByRole('tab', { name: /table/i });
    fireEvent.click(tableTab);
    expect(container.querySelector('.app-table')).toBeTruthy();
  });

  it('opens the filter builder popover from the Filter button', async () => {
    const { store, def } = await setup();
    const { container } = renderView(store, def);
    expect(container.querySelector('.qb-pop')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Filter' }));
    expect(container.querySelector('.qb-pop')).toBeTruthy();
    expect(container.querySelector('.qb')).toBeTruthy(); // FilterBuilder root
  });

  it('shows no rule-line until something is filtered; Filter opens the builder', async () => {
    const { store, def } = await setup();
    const { container } = renderView(store, def);
    expect(screen.queryByText('All items')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Filter/ }));
    expect(container.querySelector('.qb-pop')).toBeTruthy();
  });

  it('shows a "no match" empty state with a clear-filters action', async () => {
    const { store, repos, pageTypeId } = await setup();
    const def = await repos.collectionDefs.create({
      name: 'Filtered',
      icon: null,
      color: null,
      source: { entity: 'object', typeIds: [pageTypeId] },
      filter: { id: 'g', op: 'and', rules: [{ id: 'r1', prop: 'title', cmp: 'contains', value: 'zzz' }] },
      views: [{ id: 'v-list', name: 'List', surface: 'list' }],
    });
    const { container } = renderView(store, def);
    expect(container.querySelector('.an-empty')).toBeTruthy();
    expect(screen.getByText(/no items match this filter/i)).toBeTruthy();
    // Clearing filters brings the rows back.
    fireEvent.click(screen.getByRole('button', { name: /clear filters/i }));
    expect(screen.getByText('Alpha')).toBeTruthy();
  });

  it('shows an "empty collection" state when nothing matches and no filter is set', async () => {
    const { store, repos } = await setup();
    const def = await repos.collectionDefs.create({
      name: 'Tasks',
      icon: null,
      color: null,
      source: { entity: 'block' },
      filter: { id: 'g', op: 'and', rules: [] },
      views: [{ id: 'v-list', name: 'List', surface: 'list' }],
    });
    renderView(store, def);
    expect(screen.getByText(/this collection is empty/i)).toBeTruthy();
  });

  it('adds a view of the next unused surface', async () => {
    const { store, def } = await setup();
    renderView(store, def);
    expect(screen.queryByRole('tab', { name: /board/i })).toBeNull();
    fireEvent.click(screen.getByLabelText(/add view/i));
    expect(screen.getByRole('tab', { name: /board/i })).toBeTruthy();
  });

  it('persists sort into the active view', async () => {
    const { store, def, repos } = await setup();
    renderView(store, def);
    fireEvent.click(screen.getByRole('button', { name: 'Sort' }));
    fireEvent.click(screen.getByRole('button', { name: /add sort/i }));
    const saved = await repos.collectionDefs.findById(def.id);
    const listView = saved!.views.find((v) => v.id === 'v-list');
    expect(listView?.sort?.length).toBe(1);
  });

  it('renames the collection from the title field', async () => {
    const { store, def, repos } = await setup();
    renderView(store, def);
    const nameInput = screen.getByLabelText('Collection name');
    fireEvent.change(nameInput, { target: { value: 'Renamed' } });
    fireEvent.blur(nameInput);
    const saved = await repos.collectionDefs.findById(def.id);
    expect(saved!.name).toBe('Renamed');
  });

  it('sets the collection color from the options menu', async () => {
    const { store, def, repos } = await setup();
    renderView(store, def);
    fireEvent.click(screen.getByRole('button', { name: 'Collection options' }));
    fireEvent.click(screen.getByRole('button', { name: 'green' }));
    const saved = await repos.collectionDefs.findById(def.id);
    expect(saved!.color).toBe('green');
  });

  it('deletes the active view from the options menu', async () => {
    const { store, def, repos } = await setup();
    renderView(store, def);
    fireEvent.click(screen.getByRole('tab', { name: /table/i })); // make Table active
    fireEvent.click(screen.getByRole('button', { name: 'Collection options' }));
    fireEvent.click(screen.getByRole('button', { name: /delete view/i }));
    expect(screen.queryByRole('tab', { name: /table/i })).toBeNull();
    expect(screen.getByRole('tab', { name: /list/i })).toBeTruthy();
    const saved = await repos.collectionDefs.findById(def.id);
    expect(saved!.views.length).toBe(1);
  });

  it('deletes the whole collection from the options menu', async () => {
    const { store, def, repos } = await setup();
    renderView(store, def);
    fireEvent.click(screen.getByRole('button', { name: 'Collection options' }));
    fireEvent.click(screen.getByRole('button', { name: /delete collection/i }));
    await waitFor(async () => expect(await repos.collectionDefs.findById(def.id)).toBeNull());
  });
});
