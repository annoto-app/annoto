import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import type { NodeViewProps } from '@tiptap/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider } from '../../stores/NavContext';
import { useNav } from '../../stores/NavContext';
import type { ViewTarget } from '../../lib/nav/target';
import { QueryEmbedNodeView } from './QueryEmbedNodeView';

function props(queryId: string | null, updateAttributes = vi.fn()): NodeViewProps {
  return {
    node: { attrs: { queryId } },
    updateAttributes,
  } as unknown as NodeViewProps;
}

let captured: ViewTarget | null = null;
function NavProbe() { const nav = useNav(); captured = nav.currentTarget; return null; }

/** No filter over every object: it spans the types. */
const EVERY_OBJECT = { source: { entity: 'object', typeIds: 'any' } } as const;

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  await store.getState().loadObjects();
  const pid = await store.getState().createObject(pageTypeId);
  await store.getState().renameObject(pid, 'Target');
    const defId = await store.getState().createCollectionDef('All pages');
  await store.getState().updateCollectionDef(defId, EVERY_OBJECT);
  return { store, defId };
}

async function setupMultiType() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const noteType = await repos.objectTypes.create({
    name: 'Note',
    properties: [{ id: 'note-tag', name: 'Tag', kind: 'label', choices: ['A', 'B'] }],
  });
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  await store.getState().loadObjects();
  const pid1 = await store.getState().createObject(pageTypeId);
  await store.getState().renameObject(pid1, 'Page One');
  const nid1 = await store.getState().createObject(noteType.id);
  await store.getState().renameObject(nid1, 'Note One');
  const defId = await store.getState().createCollectionDef('Mix');
  await store.getState().updateCollectionDef(defId, EVERY_OBJECT);
  return { store, defId };
}

describe('QueryEmbedNodeView', () => {
  it('shows a collection picker when unset and updates the attr on choice', async () => {
    const { store, defId } = await setup();
    const updateAttributes = vi.fn();
    render(
      <NavProvider>
        <NavProbe />
        <WorkspaceProvider store={store}>
          <QueryEmbedNodeView {...props(null, updateAttributes)} />
        </WorkspaceProvider>
      </NavProvider>,
    );
    const select = screen.getByLabelText('Choose a collection') as HTMLSelectElement;
    expect(select).toBeInTheDocument();
    fireEvent.change(select, { target: { value: defId } });
    expect(updateAttributes).toHaveBeenCalledWith({ queryId: defId });
  });

  it('renders results for the chosen collection and selects an object on click', async () => {
    captured = null;
    const { store, defId } = await setup();
    render(
      <NavProvider>
        <NavProbe />
        <WorkspaceProvider store={store}>
          <QueryEmbedNodeView {...props(defId)} />
        </WorkspaceProvider>
      </NavProvider>,
    );
    const card = await screen.findByRole('button', { name: 'Target' });
    fireEvent.click(card);
    await waitFor(() => expect(captured?.kind).toBe('object'));
  });

  it('multi-type embed renders results from both types', async () => {
    const { store, defId } = await setupMultiType();
    render(
      <NavProvider>
        <NavProbe />
        <WorkspaceProvider store={store}>
          <QueryEmbedNodeView {...props(defId)} />
        </WorkspaceProvider>
      </NavProvider>,
    );
    const pageCard = await screen.findByRole('button', { name: 'Page One' });
    const noteCard = await screen.findByRole('button', { name: 'Note One' });
    expect(pageCard).toBeInTheDocument();
    expect(noteCard).toBeInTheDocument();
  });

  it('renders a plain collection_def referenced directly by its id', async () => {
    const { store } = await setup(); // setup() created a Page object titled "Target"
    const defId = await store.getState().createCollectionDef('Everything');
    await store.getState().updateCollectionDef(defId, EVERY_OBJECT);
    render(
      <NavProvider>
        <NavProbe />
        <WorkspaceProvider store={store}>
          <QueryEmbedNodeView {...props(defId)} />
        </WorkspaceProvider>
      </NavProvider>,
    );
    expect(await screen.findByRole('button', { name: 'Target' })).toBeInTheDocument();
  });

  it('shows "Collection not found" when the ref is dangling', async () => {
    const { store } = await setup();
    render(
      <NavProvider>
        <NavProbe />
        <WorkspaceProvider store={store}>
          <QueryEmbedNodeView {...props('gone')} />
        </WorkspaceProvider>
      </NavProvider>,
    );
    await act(async () => {});
    expect(screen.getByText('Collection not found')).toBeInTheDocument();
  });

  it('shows an error state (not "not found") when the async load fails, and Retry re-runs it', async () => {
    const { store } = await setup();
    // Force the async def lookup to reject (e.g. a DB/IO failure).
    const failing = vi.fn(() => Promise.reject(new Error('db down')));
    act(() => { store.setState({ getCollectionDef: failing }); });

    render(
      <NavProvider>
        <NavProbe />
        <WorkspaceProvider store={store}>
          <QueryEmbedNodeView {...props('contextual-id')} />
        </WorkspaceProvider>
      </NavProvider>,
    );

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/couldn.t load this collection/i);
    expect(screen.queryByText('Collection not found')).not.toBeInTheDocument();

    const callsBeforeRetry = failing.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(failing.mock.calls.length).toBeGreaterThan(callsBeforeRetry));
  });
});
