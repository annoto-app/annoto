import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider } from '../../stores/NavContext';
import type { AnnotoObject } from '../../types/domain';
import { PropertyPanel } from './PropertyPanel';

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  const bookTypeId = await store.getState().createType({ name: 'Book' });
  await store.getState().updateType(bookTypeId, { properties: [{ id: 'p1', name: 'Author', kind: 'text' }] });
  const objectId = await store.getState().createObject(bookTypeId);
  await store.getState().loadObjectTypes();
  return { store, objectId };
}

function getObjectById(store: Awaited<ReturnType<typeof setup>>['store'], id: string): AnnotoObject {
  return store.getState().objects.find((o) => o.id === id)!;
}

describe('PropertyPanel', () => {
  it('renders a row per property of the object type and persists edits', async () => {
    const { store, objectId } = await setup();
    render(
      <NavProvider initial={{ kind: 'object', objectId }}>
        <WorkspaceProvider store={store}>
          <PropertyPanel object={getObjectById(store, objectId)} />
        </WorkspaceProvider>
      </NavProvider>,
    );
    fireEvent.click(screen.getByText('Author'));
    const input = screen.getByLabelText(/Author/);
    fireEvent.change(input, { target: { value: 'Asimov' } });
    fireEvent.blur(input);
    await waitFor(() => expect(getObjectById(store, objectId).properties).toEqual({ p1: 'Asimov' }));
  });

  it('renders nothing when the type has no properties', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const repos = createRepos(db);
    const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
    const store = createWorkspaceStore(repos, pageTypeId);
    await store.getState().loadObjectTypes();
    const objectId = await store.getState().createObject(pageTypeId);
    const { container } = render(
      <NavProvider initial={{ kind: 'object', objectId }}>
        <WorkspaceProvider store={store}>
          <PropertyPanel object={getObjectById(store, objectId)} />
        </WorkspaceProvider>
      </NavProvider>,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('renders an object-kind row with a chip for a referenced object', async () => {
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
    await store.getState().setPropertyValue(meetingId, 'p1', [alice.id]);

    render(
      <NavProvider initial={{ kind: 'object', objectId: meetingId }}>
        <WorkspaceProvider store={store}>
          <PropertyPanel object={getObjectById(store, meetingId)} />
        </WorkspaceProvider>
      </NavProvider>,
    );
    expect(screen.getByText('Alice')).toBeInTheDocument();
  });
});
