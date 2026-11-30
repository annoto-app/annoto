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
import { wikilinkNodeJSON, extractLinkEdges } from '../../lib/editor/wikilink';
import { LinkedReferences } from './LinkedReferences';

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

async function renderRefs() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  const target = await repos.objects.create({ typeId: pageTypeId, title: 'Target' });
  const source = await repos.objects.create({ typeId: pageTypeId, title: 'Source' });
  await repos.objectDocs.save(source.id, {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'mentions ' }, wikilinkNodeJSON(target.id, 'Target')] }],
  });
  await repos.links.syncForObject(source.id, [target.id]);
  await store.getState().loadObjects();
  captured = null;
  render(
    <NavProvider>
      <NavProbe />
      <WorkspaceProvider store={store}>
        <StoreLinkedObjectViewProvider objectId={target.id}>
          <LinkedReferences />
        </StoreLinkedObjectViewProvider>
      </WorkspaceProvider>
    </NavProvider>,
  );
  return { store, source };
}

describe('LinkedReferences', () => {
  it('lists backlinks and navigates on click', async () => {
    const { source } = await renderRefs();
    await waitFor(() => screen.getByText(/Source/));
    fireEvent.click(screen.getByText(/Source/));
    await waitFor(() => expect(captured).toEqual({ kind: 'object', objectId: source.id }));
  });
});

describe('LinkedReferences related section', () => {
  it('renders an incoming relation with the source title and property name', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const repos = createRepos(db);
    const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
    const store = createWorkspaceStore(repos, pageTypeId);
    await store.getState().loadObjectTypes();
    const meetingType = await store.getState().createType({ name: 'Meeting' });
    await store.getState().updateType(meetingType, { properties: [{ id: 'p1', name: 'People', kind: 'object' }] });
    await store.getState().loadObjectTypes();
    const alice = await repos.objects.create({ typeId: pageTypeId, title: 'Alice' });
    await store.getState().loadObjects();
    const meetingId = await store.getState().createObject(meetingType);
    await store.getState().renameObject(meetingId, 'Meeting');
    await store.getState().setPropertyValue(meetingId, 'p1', [alice.id]);

    render(
      <NavProvider>
        <WorkspaceProvider store={store}>
          <StoreLinkedObjectViewProvider objectId={alice.id}>
            <LinkedReferences />
          </StoreLinkedObjectViewProvider>
        </WorkspaceProvider>
      </NavProvider>,
    );
    // Incoming relations are merged into the single Linked references list; the
    // source title and its "Linked as <property>" detail still render.
    await waitFor(() => expect(screen.getByText(/Linked as People/)).toBeInTheDocument());
    expect(screen.getAllByText('Meeting').length).toBeGreaterThan(0);
  });
});

// Regression for #3 — a source that references the target through MORE THAN ONE
// path (two wikilinks, OR a wikilink PLUS an object-relation property) must
// appear exactly ONCE in Linked references, with no duplicate React keys.
describe('LinkedReferences dedupes a multi-linking source (#3)', () => {
  it('lists a source once when it wikilinks the target twice', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const repos = createRepos(db);
    const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
    const store = createWorkspaceStore(repos, pageTypeId);
    const target = await repos.objects.create({ typeId: pageTypeId, title: 'Target' });
    const source = await repos.objects.create({ typeId: pageTypeId, title: 'Repeater' });
    // Two [[Target]] wikilinks in the same source document.
    await repos.objectDocs.save(source.id, {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'one ' }, wikilinkNodeJSON(target.id, 'Target')] },
        { type: 'paragraph', content: [{ type: 'text', text: 'two ' }, wikilinkNodeJSON(target.id, 'Target')] },
      ],
    });
    await repos.links.syncForObject(source.id, extractLinkEdges({
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'one ' }, wikilinkNodeJSON(target.id, 'Target')] },
        { type: 'paragraph', content: [{ type: 'text', text: 'two ' }, wikilinkNodeJSON(target.id, 'Target')] },
      ],
    }));
    await store.getState().loadObjects();

    render(
      <NavProvider>
        <WorkspaceProvider store={store}>
          <StoreLinkedObjectViewProvider objectId={target.id}>
            <LinkedReferences />
          </StoreLinkedObjectViewProvider>
        </WorkspaceProvider>
      </NavProvider>,
    );
    await waitFor(() => expect(screen.getAllByText(/Repeater/).length).toBeGreaterThan(0));
    expect(screen.getAllByText(/Repeater/)).toHaveLength(1);
  });

  it('lists a source once when it both wikilinks AND relates to the target', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const repos = createRepos(db);
    const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
    const store = createWorkspaceStore(repos, pageTypeId);
    await store.getState().loadObjectTypes();
    const meetingType = await store.getState().createType({ name: 'Meeting' });
    await store.getState().updateType(meetingType, { properties: [{ id: 'p1', name: 'People', kind: 'object' }] });
    await store.getState().loadObjectTypes();
    const alice = await repos.objects.create({ typeId: pageTypeId, title: 'Alice' });
    await store.getState().loadObjects();
    const meetingId = await store.getState().createObject(meetingType);
    await store.getState().renameObject(meetingId, 'Standup');
    // Relation: Standup.People -> Alice
    await store.getState().setPropertyValue(meetingId, 'p1', [alice.id]);
    // Wikilink: Standup's doc also [[Alice]] — same source object, overlapping path.
    await repos.objectDocs.save(meetingId, {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'notes ' }, wikilinkNodeJSON(alice.id, 'Alice')] }],
    });
    await repos.links.syncForObject(meetingId, [alice.id]);
    await store.getState().loadObjects();

    render(
      <NavProvider>
        <WorkspaceProvider store={store}>
          <StoreLinkedObjectViewProvider objectId={alice.id}>
            <LinkedReferences />
          </StoreLinkedObjectViewProvider>
        </WorkspaceProvider>
      </NavProvider>,
    );
    await waitFor(() => expect(screen.getAllByText(/Standup/).length).toBeGreaterThan(0));
    // The Standup source must appear exactly once across Linked references.
    expect(screen.getAllByText(/Standup/)).toHaveLength(1);
  });
});
