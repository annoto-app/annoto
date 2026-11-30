import { describe, it, expect } from 'vitest';
import { useState, useEffect, type ReactNode } from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider, useWorkspaceSelector, useWorkspaceStoreApi } from '../../stores/WorkspaceContext';
import { NavProvider, useNav } from '../../stores/NavContext';
import { ObjectViewDataProvider } from '../../stores/ViewDataContext';
import type { ObjectViewData } from '../../stores/useViewData';
import type { ViewTarget } from '../../lib/nav/target';
import { SELF } from '../../lib/collections/selfFilter';
import { ContextualQuerySections } from './ContextualQuerySections';

/**
 * Reactive bridge: mirrors what ObjectView/useViewData does in production.
 * Subscribes to catalogVersion so it re-fetches per-object data after every
 * store write and feeds fresh data into the context.
 */
function StoreLinkedObjectViewProvider({ objectId, children }: { objectId: string | null; children: ReactNode }) {
  const api = useWorkspaceStoreApi();
  const catalogVersion = useWorkspaceSelector((s) => s.catalogVersion);

  const [data, setData] = useState<ObjectViewData>({
    kind: 'object',
    objectId,
    doc: null,
    docVersion: 0,
    backlinks: [],
    incomingRelations: [],
    objectTags: [],
    contextualSections: [],
  });

  useEffect(() => {
    if (!objectId) {
      setData((d) => ({
        ...d,
        objectId: null,
        backlinks: [],
        incomingRelations: [],
        objectTags: [],
        contextualSections: [],
      }));
      return;
    }
    const s = api.getState();
    void Promise.all([
      s.getObjectTags(objectId),
      s.getBacklinks(objectId),
      s.getIncomingRelations(objectId),
      s.getContextualSections(objectId),
    ]).then(([objectTags, backlinks, incomingRelations, contextualSections]) => {
      setData({
        kind: 'object',
        objectId,
        doc: null,
        docVersion: 0,
        backlinks,
        incomingRelations,
        objectTags,
        contextualSections,
      });
    });
  }, [objectId, catalogVersion, api]);

  return <ObjectViewDataProvider value={data}>{children}</ObjectViewDataProvider>;
}

let captured: ViewTarget | null = null;
function NavProbe() { const nav = useNav(); captured = nav.currentTarget; return null; }

async function setupWithContextualSection() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  await store.getState().loadObjects();

  // Create Project type (owner) and Task type (target)
  const projectTypeId = await store.getState().createType({ name: 'ProjectCQS' });
  await store.getState().loadObjectTypes();

  const taskTypeId = await store.getState().createType({ name: 'TaskCQS' });
  await store.getState().updateType(taskTypeId, {
    properties: [{ id: 'project', name: 'Project', kind: 'object' }],
  });
  await store.getState().loadObjectTypes();

  // Owned contextual collection on Project: tasks where project contains $self
  const cqId = await store.getState().createCollectionDef('Related Tasks', projectTypeId);
  await store.getState().updateCollectionDef(cqId, {
    source: { entity: 'object', typeIds: [taskTypeId] },
    filter: { id: '', op: 'and', rules: [{ id: '', prop: 'project', cmp: 'has', value: SELF }] },
  });

  // Create a Project object
  const projObj = await repos.objects.create({ typeId: projectTypeId, title: 'Alpha Project' });
  await store.getState().loadObjects();

  // Create a linked Task
  const linkedTask = await repos.objects.create({ typeId: taskTypeId, title: 'Task Alpha' });
  await store.getState().loadObjects();
  await store.getState().setPropertyValue(linkedTask.id, 'project', [projObj.id]);
  await store.getState().loadObjects();

  return { store, projObj, linkedTask };
}

describe('ContextualQuerySections', () => {
  it('renders the query name heading and linked result when sections exist', async () => {
    const { store, projObj } = await setupWithContextualSection();

    render(
      <NavProvider>
        <WorkspaceProvider store={store}>
          <StoreLinkedObjectViewProvider objectId={projObj.id}>
            <ContextualQuerySections />
          </StoreLinkedObjectViewProvider>
        </WorkspaceProvider>
      </NavProvider>,
    );

    // Should show the query name as a heading
    await waitFor(() => expect(screen.getByText('Related Tasks')).toBeInTheDocument());

    // Should show the linked task title in the results
    expect(screen.getByText('Task Alpha')).toBeInTheDocument();
  });

  it('clicking a result navigates to it via selectObject', async () => {
    const { store, projObj, linkedTask } = await setupWithContextualSection();
    captured = null;

    render(
      <NavProvider>
        <NavProbe />
        <WorkspaceProvider store={store}>
          <StoreLinkedObjectViewProvider objectId={projObj.id}>
            <ContextualQuerySections />
          </StoreLinkedObjectViewProvider>
        </WorkspaceProvider>
      </NavProvider>,
    );

    await waitFor(() => screen.getByText('Task Alpha'));
    fireEvent.click(screen.getByText('Task Alpha'));
    await waitFor(() => expect(captured).toEqual({ kind: 'object', objectId: linkedTask.id }));
  });

  it('renders nothing (null) when there are no contextual sections', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const repos = createRepos(db);
    const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
    const store = createWorkspaceStore(repos, pageTypeId);
    await store.getState().loadObjectTypes();
    await store.getState().loadObjects();

    // Create a plain page object (no owned collections on Page type)
    const obj = await repos.objects.create({ typeId: pageTypeId, title: 'Plain Page' });
    await store.getState().loadObjects();

    const result = render(
      <NavProvider>
        <WorkspaceProvider store={store}>
          <StoreLinkedObjectViewProvider objectId={obj.id}>
            <ContextualQuerySections />
          </StoreLinkedObjectViewProvider>
        </WorkspaceProvider>
      </NavProvider>,
    );

    // No sections rendered — wait for the async context fetch to settle first
    await waitFor(() => expect(result.container.firstChild).toBeNull());
  });
});
