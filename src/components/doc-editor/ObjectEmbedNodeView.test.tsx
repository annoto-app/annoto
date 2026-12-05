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
import { ObjectEmbedNodeView } from './ObjectEmbedNodeView';

function props(objectId: string | null, updateAttributes = vi.fn()): NodeViewProps {
  return {
    node: { attrs: { objectId } },
    updateAttributes,
  } as unknown as NodeViewProps;
}

let captured: ViewTarget | null = null;
function NavProbe() { const nav = useNav(); captured = nav.currentTarget; return null; }

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const allTypes = await repos.objectTypes.findAll();
  const pageTypeId = allTypes.find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  await store.getState().loadObjects();
  return { store, repos, pageTypeId, allTypes };
}

async function setupWithPage() {
  const env = await setup();
  const pageId = await env.store.getState().createObject(env.pageTypeId);
  await env.store.getState().renameObject(pageId, 'My Page');
  await env.store.getState().loadObjects();
  return { ...env, pageId };
}

async function setupWithTaskObject() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const allTypes = await repos.objectTypes.findAll();
  const pageTypeId = allTypes.find((t) => t.name === 'Page')!.id;

  // Create a type with a checkbox property (acts as a task type)
  const taskType = await repos.objectTypes.create({
    name: 'Task',
    properties: [
      { id: 'cb-1', name: 'Status', kind: 'checkbox' as const },
      { id: 'date-1', name: 'Due', kind: 'date' as const },
    ],
  });

  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  await store.getState().loadObjects();

  // Create an object of task type
  const taskObjectId = await store.getState().createObject(taskType.id);
  await store.getState().renameObject(taskObjectId, 'Do the thing');
  await store.getState().loadObjects();

  return { store, repos, pageTypeId, taskObjectId, taskType };
}

async function setupWithLabelTaskObject(initialStatus?: string) {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const allTypes = await repos.objectTypes.findAll();
  const pageTypeId = allTypes.find((t) => t.name === 'Page')!.id;

  // Create a type with a status-label property (Todo/Doing/Done) — acts as a task type
  const taskType = await repos.objectTypes.create({
    name: 'LabelTask',
    properties: [
      { id: 'status', name: 'Status', kind: 'label' as const, choices: ['Todo', 'Doing', 'Done'] },
    ],
  });

  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  await store.getState().loadObjects();

  // Create an object of the label-task type
  const taskObjectId = await store.getState().createObject(taskType.id);
  await store.getState().renameObject(taskObjectId, 'Ship the label task');
  if (initialStatus !== undefined) {
    await store.getState().setPropertyValue(taskObjectId, 'status', initialStatus);
  }
  await store.getState().loadObjects();

  return { store, repos, pageTypeId, taskObjectId, taskType };
}

describe('ObjectEmbedNodeView', () => {
  it('renders a picker when objectId is null', async () => {
    const { store } = await setupWithPage();
    const updateAttributes = vi.fn();
    render(
      <NavProvider>
        <NavProbe />
        <WorkspaceProvider store={store}>
          <ObjectEmbedNodeView {...props(null, updateAttributes)} />
        </WorkspaceProvider>
      </NavProvider>,
    );
    const input = screen.getByPlaceholderText(/search objects/i);
    expect(input).toBeInTheDocument();
  });

  it('picker lists matching objects and picking calls updateAttributes', async () => {
    const { store, pageId } = await setupWithPage();
    const updateAttributes = vi.fn();
    render(
      <NavProvider>
        <NavProbe />
        <WorkspaceProvider store={store}>
          <ObjectEmbedNodeView {...props(null, updateAttributes)} />
        </WorkspaceProvider>
      </NavProvider>,
    );
    const input = screen.getByPlaceholderText(/search objects/i);
    fireEvent.change(input, { target: { value: 'My' } });
    const row = await screen.findByRole('button', { name: /My Page/i });
    fireEvent.click(row);
    expect(updateAttributes).toHaveBeenCalledWith({ objectId: pageId });
  });

  it('renders Missing object when objectId is dangling', async () => {
    const { store } = await setup();
    render(
      <NavProvider>
        <NavProbe />
        <WorkspaceProvider store={store}>
          <ObjectEmbedNodeView {...props('nonexistent-id')} />
        </WorkspaceProvider>
      </NavProvider>,
    );
    await act(async () => {});
    expect(screen.getByText('Missing object')).toBeInTheDocument();
  });

  it('task object renders a TriCheckbox row and title button', async () => {
    const { store, taskObjectId } = await setupWithTaskObject();
    render(
      <NavProvider>
        <NavProbe />
        <WorkspaceProvider store={store}>
          <ObjectEmbedNodeView {...props(taskObjectId)} />
        </WorkspaceProvider>
      </NavProvider>,
    );
    // TriCheckbox renders a Checkbox inside .an-tri
    const checkbox = await screen.findByRole('checkbox');
    expect(checkbox).toBeInTheDocument();
    // Title button links to the object
    const titleBtn = screen.getByRole('button', { name: /Do the thing/i });
    expect(titleBtn).toBeInTheDocument();
  });

  it('cycling TriCheckbox calls setPropertyValue with next state', async () => {
    const { store, taskObjectId } = await setupWithTaskObject();
    const spy = vi.spyOn(store.getState(), 'setPropertyValue');
    render(
      <NavProvider>
        <NavProbe />
        <WorkspaceProvider store={store}>
          <ObjectEmbedNodeView {...props(taskObjectId)} />
        </WorkspaceProvider>
      </NavProvider>,
    );
    const checkbox = await screen.findByRole('checkbox');
    fireEvent.click(checkbox);
    await waitFor(() => {
      // 'open' (unset) → 'doing'
      expect(spy).toHaveBeenCalledWith(taskObjectId, 'cb-1', 'doing');
    });
  });

  it('status-label task object renders a TriCheckbox row and title button', async () => {
    const { store, taskObjectId } = await setupWithLabelTaskObject();
    render(
      <NavProvider>
        <NavProbe />
        <WorkspaceProvider store={store}>
          <ObjectEmbedNodeView {...props(taskObjectId)} />
        </WorkspaceProvider>
      </NavProvider>,
    );
    // TriCheckbox renders a Checkbox inside .an-tri
    const checkbox = await screen.findByRole('checkbox');
    expect(checkbox).toBeInTheDocument();
    // Title button links to the object
    const titleBtn = screen.getByRole('button', { name: /Ship the label task/i });
    expect(titleBtn).toBeInTheDocument();
  });

  it('cycling a status-label task object writes the label\'s own choice string', async () => {
    const { store, taskObjectId } = await setupWithLabelTaskObject('Todo');
    const spy = vi.spyOn(store.getState(), 'setPropertyValue');
    render(
      <NavProvider>
        <NavProbe />
        <WorkspaceProvider store={store}>
          <ObjectEmbedNodeView {...props(taskObjectId)} />
        </WorkspaceProvider>
      </NavProvider>,
    );
    const checkbox = await screen.findByRole('checkbox');
    fireEvent.click(checkbox);
    await waitFor(() => {
      // 'Todo' → 'Doing' (the label's own choice string, not a generic TaskState)
      expect(spy).toHaveBeenCalledWith(taskObjectId, 'status', 'Doing');
    });
  });

  it('non-task object renders an object row, with its menu, and click navigates', async () => {
    captured = null;
    const { store, pageId } = await setupWithPage();
    render(
      <NavProvider>
        <NavProbe />
        <WorkspaceProvider store={store}>
          <ObjectEmbedNodeView {...props(pageId)} />
        </WorkspaceProvider>
      </NavProvider>,
    );
    // The row is a button named by the object's title; its menu is a button of its own
    const chip = await screen.findByRole('button', { name: /^My Page/i });
    expect(screen.getByRole('button', { name: 'More for My Page' })).toBeInTheDocument();
    fireEvent.click(chip);
    await waitFor(() => expect(captured).toEqual({ kind: 'object', objectId: pageId }));
  });
});
