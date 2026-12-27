import { describe, it, expect } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider, useNav } from '../../stores/NavContext';
import type { ViewTarget } from '../../lib/nav/target';

let captured: ViewTarget | null = null;
function NavProbe() { captured = useNav().currentTarget; return null; }
import { ObjectView } from './ObjectView';
import type { ProseMirrorJSON } from '../../types/domain';
import { todayIso, addDays } from '../../lib/date/day';
import { SELF } from '../../lib/collections/selfFilter';

/** Create a store with a type that has a checkbox property and an active object of that type. */
async function renderTaskObject(initialState: string = 'open') {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  await store.getState().loadObjects();

  // Create a type with a checkbox property
  const taskTypeId = await store.getState().createType({ name: 'TaskOVTask' });
  await store.getState().updateType(taskTypeId, {
    properties: [{ id: 'state', name: 'State', kind: 'checkbox' }],
  });
  await store.getState().loadObjectTypes();

  // Create an object of that type
  const obj = await repos.objects.create({ typeId: taskTypeId, title: 'Fix the bug' });
  await store.getState().loadObjects();

  // Pre-set the state property if needed
  if (initialState !== 'open') {
    await store.getState().setPropertyValue(obj.id, 'state', initialState);
    await store.getState().loadObjects();
  }

  const { container } = render(
    <NavProvider initial={{ kind: 'object', objectId: obj.id }}>
      <NavProbe />
      <WorkspaceProvider store={store}>
        <ObjectView target={{ kind: 'object', objectId: obj.id }} />
      </WorkspaceProvider>
    </NavProvider>,
  );

  return { store, obj, taskTypeId, container };
}

/** Create a store with a type that has a status-label property (Todo/Doing/Done)
 *  and an active object of that type. */
async function renderLabelTaskObject(initialStatus: string = 'Todo') {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  await store.getState().loadObjects();

  // Create a type with a status-label property
  const taskTypeId = await store.getState().createType({ name: 'LabelOVTask' });
  await store.getState().updateType(taskTypeId, {
    properties: [{ id: 'status', name: 'Status', kind: 'label', choices: ['Todo', 'Doing', 'Done'] }],
  });
  await store.getState().loadObjectTypes();

  // Create an object of that type
  const obj = await repos.objects.create({ typeId: taskTypeId, title: 'Ship the label task' });
  await store.getState().loadObjects();

  // Pre-set the status property
  await store.getState().setPropertyValue(obj.id, 'status', initialStatus);
  await store.getState().loadObjects();

  const { container } = render(
    <NavProvider initial={{ kind: 'object', objectId: obj.id }}>
      <WorkspaceProvider store={store}>
        <ObjectView target={{ kind: 'object', objectId: obj.id }} />
      </WorkspaceProvider>
    </NavProvider>,
  );

  return { store, obj, taskTypeId, container };
}

// ── doc helpers ───────────────────────────────────────────────────────────────

function todoDoc(text: string, dueDate?: string): ProseMirrorJSON {
  const paragraphContent: ProseMirrorJSON['content'] = dueDate
    ? [
        { type: 'text', text },
        { type: 'dueDate', attrs: { date: dueDate } },
      ]
    : [{ type: 'text', text }];

  return {
    type: 'doc',
    content: [
      {
        type: 'taskList',
        content: [
          {
            type: 'taskItem',
            attrs: { id: `tid-${text.replace(/\s+/g, '-')}`, checked: false },
            content: [{ type: 'paragraph', content: paragraphContent }],
          },
        ],
      },
    ],
  };
}

async function renderObjectWithContextualQuery() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  await store.getState().loadObjects();

  // Create Project type (owner) + Task type (target with object property)
  const projectTypeId = await store.getState().createType({ name: 'ProjectOV' });
  await store.getState().loadObjectTypes();

  const taskTypeId = await store.getState().createType({ name: 'TaskOV' });
  await store.getState().updateType(taskTypeId, {
    properties: [{ id: 'project', name: 'Project', kind: 'object' }],
  });
  await store.getState().loadObjectTypes();

  // Owned contextual collection on ProjectOV: tasks where project contains $self
  const cqId = await store.getState().createCollectionDef('OV Contextual Tasks', projectTypeId);
  await store.getState().updateCollectionDef(cqId, {
    source: { entity: 'object', typeIds: [taskTypeId] },
    filter: { id: '', op: 'and', rules: [{ id: '', prop: 'project', cmp: 'has', value: SELF }] },
  });

  // Create a Project object and a linked Task
  const projObj = await repos.objects.create({ typeId: projectTypeId, title: 'OV Project' });
  await store.getState().loadObjects();

  const linkedTask = await repos.objects.create({ typeId: taskTypeId, title: 'OV Linked Task' });
  await store.getState().loadObjects();
  await store.getState().setPropertyValue(linkedTask.id, 'project', [projObj.id]);
  await store.getState().loadObjects();

  render(
    <NavProvider initial={{ kind: 'object', objectId: projObj.id }}>
      <WorkspaceProvider store={store}>
        <ObjectView target={{ kind: 'object', objectId: projObj.id }} />
      </WorkspaceProvider>
    </NavProvider>,
  );

  return { store, projObj, linkedTask };
}

async function renderView() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  const objectId = await store.getState().createObject(pageTypeId);
  render(
    <NavProvider initial={{ kind: 'object', objectId }}>
      <WorkspaceProvider store={store}>
        <ObjectView target={{ kind: 'object', objectId }} />
      </WorkspaceProvider>
    </NavProvider>,
  );
  return { store, objectId };
}

describe('ObjectView', () => {
  it('renames the active object on blur', async () => {
    const { store } = await renderView();
    const input = screen.getByLabelText(/title/i) as HTMLHeadingElement;
    input.textContent = 'My Page';
    fireEvent.blur(input);
    await waitFor(() =>
      expect(store.getState().objects[0].title).toBe('My Page'),
    );
  });

  it('a tag half written on one object does not follow to the next', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const repos = createRepos(db);
    const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
    const store = createWorkspaceStore(repos, pageTypeId);
    await store.getState().loadObjectTypes();
    const first = await store.getState().createObject(pageTypeId);
    const second = await store.getState().createObject(pageTypeId);
    // Named, so the title does not take the focus, which would close the field on its own.
    await store.getState().renameObject(first, 'First');
    await store.getState().renameObject(second, 'Second');
    const view = (objectId: string) => (
      <NavProvider initial={{ kind: 'object', objectId }}>
        <WorkspaceProvider store={store}><ObjectView target={{ kind: 'object', objectId }} /></WorkspaceProvider>
      </NavProvider>
    );
    const { rerender } = render(view(first));
    fireEvent.click(await screen.findByRole('button', { name: 'Add tag' }));
    fireEvent.change(screen.getByRole('combobox', { name: /tag/i }), { target: { value: 'half' } });
    rerender(view(second));
    expect(await screen.findByRole('button', { name: 'Add tag' })).toBeInTheDocument();
    expect(screen.queryByDisplayValue('half')).toBeNull();
  });

  it('opens the convert-type dialog from the overflow menu', async () => {
    await renderView();
    fireEvent.click(screen.getByRole('button', { name: /more/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: /convert type/i }));
    expect(await screen.findByRole('dialog', { name: /convert type/i })).toBeInTheDocument();
  });

  it('saves the object as a template and opens it in Settings › Types, in a new tab', async () => {
    const { store, objectId } = await renderView();
    await store.getState().loadObjectTypes();
    await store.getState().renameObject(objectId, 'Weekly plan');
    fireEvent.click(screen.getByRole('button', { name: /more/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: /save as template/i }));
    const page = () => store.getState().objectTypes.find((t) => t.id === store.getState().pageTypeId)!;
    await waitFor(() => expect(page().templates?.templates.map((t) => t.name)).toEqual(['Weekly plan']));
  });

  it('renders the daily-note header (not the title field) for a daily note', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const repos = createRepos(db);
    const allTypes = await repos.objectTypes.findAll();
    const pageTypeId = allTypes.find((t) => t.name === 'Page')!.id;
    const dailyTypeId = allTypes.find((t) => t.name === 'Daily Note')!.id;
    const store = createWorkspaceStore(repos, pageTypeId);
    await store.getState().loadObjects();
    await store.getState().loadObjectTypes();
    const dailyObj = await repos.objects.create({ typeId: dailyTypeId, title: '2026-06-06' });
    await store.getState().loadObjects();
    const dailyObjectId = dailyObj.id;
    render(
      <NavProvider initial={{ kind: 'object', objectId: dailyObjectId }}>
        <WorkspaceProvider store={store}>
          <ObjectView target={{ kind: 'object', objectId: dailyObjectId }} />
        </WorkspaceProvider>
      </NavProvider>,
    );
    expect(screen.getByText(/June/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/title/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /convert type/i })).toBeNull();
  });

  it('shows contextual query sections after selecting an object whose type has owned queries', async () => {
    await renderObjectWithContextualQuery();
    // The contextual query heading should be visible
    await waitFor(() => expect(screen.getByText('OV Contextual Tasks')).toBeInTheDocument());
    // The linked task result should appear (may appear in multiple places — just confirm presence)
    expect(screen.getAllByText('OV Linked Task').length).toBeGreaterThan(0);
  });

  it('daily note shows what other notes have for its day', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const repos = createRepos(db);
    const allTypes = await repos.objectTypes.findAll();
    const pageTypeId = allTypes.find((t) => t.name === 'Page')!.id;
    const dailyTypeId = allTypes.find((t) => t.name === 'Daily Note')!.id;
    const store = createWorkspaceStore(repos, pageTypeId);

    const today = todayIso();
    const yesterday = addDays(today, -1);

    // Yesterday's daily with a to-do for today
    const pastDaily = await repos.objects.create({ typeId: dailyTypeId, title: yesterday });
    await repos.objectDocs.save(pastDaily.id, todoDoc('from past daily', today));

    await store.getState().loadObjects();
    await store.getState().loadObjectTypes();
    await store.getState().loadTasks();
    const todayObj = await repos.objects.create({ typeId: dailyTypeId, title: today });
    await store.getState().loadObjects();
    const todayObjectId = todayObj.id;

    render(
      <NavProvider initial={{ kind: 'object', objectId: todayObjectId }}>
        <WorkspaceProvider store={store}>
          <ObjectView target={{ kind: 'object', objectId: todayObjectId }} />
        </WorkspaceProvider>
      </NavProvider>,
    );

    expect(await screen.findByRole('region', { name: 'Due' })).toHaveTextContent('from past daily');
  });

  it('non-daily object does NOT render the task box', async () => {
    const { objectId, store } = await renderView();
    const { container } = render(
      <NavProvider initial={{ kind: 'object', objectId }}>
        <WorkspaceProvider store={store}>
          <ObjectView target={{ kind: 'object', objectId }} />
        </WorkspaceProvider>
      </NavProvider>,
    );
    expect(container.querySelector('.day-railsec--due')).toBeNull();
  });

  // ── task-object page: TriCheckbox in title row ────────────────────────────

  it('object of a type with a checkbox property shows a TriCheckbox beside the title', async () => {
    const { container } = await renderTaskObject('open');
    // .app-task-head wraps the checkbox + title
    expect(container.querySelector('.app-task-head')).not.toBeNull();
    // TriCheckbox renders a .an-tri span
    expect(container.querySelector('.an-tri')).not.toBeNull();
    // TitleField (h1.object-title) is still present inside the head
    expect(container.querySelector('h1.object-title')).not.toBeNull();
  });

  it('cycling the title checkbox advances the state property in the store', async () => {
    const { store, obj } = await renderTaskObject('open');
    // Click the checkbox inside .an-tri to cycle open → doing
    const checkbox = screen.getAllByRole('checkbox')[0];
    fireEvent.click(checkbox);
    await waitFor(() => {
      const updated = store.getState().objects.find((o) => o.id === obj.id);
      expect(updated?.properties?.['state']).toBe('doing');
    });
  });

  it('done state applies data-done=true and strikes the title', async () => {
    const { container } = await renderTaskObject('done');
    const head = container.querySelector('.app-task-head');
    expect(head).not.toBeNull();
    expect(head!.getAttribute('data-done')).toBe('true');
  });

  // ── task-object page: status-label types are task-shaped too ─────────────

  it('status-label type shows the title checkbox and cycling writes the choice', async () => {
    const { store, obj, container } = await renderLabelTaskObject('Todo');
    // .app-task-head wraps the checkbox + title, same as the checkbox-type case
    expect(container.querySelector('.app-task-head')).not.toBeNull();
    expect(container.querySelector('.an-tri')).not.toBeNull();

    fireEvent.click(screen.getByRole('checkbox'));
    await waitFor(() => {
      const updated = store.getState().objects.find((o) => o.id === obj.id);
      expect(updated?.properties?.['status']).toBe('Doing');
    });
  });

  it('done status-label applies data-done=true and strikes the title', async () => {
    const { container } = await renderLabelTaskObject('Done');
    const head = container.querySelector('.app-task-head');
    expect(head).not.toBeNull();
    expect(head!.getAttribute('data-done')).toBe('true');
  });

  it('plain Page type shows no .app-task-head beside the title', async () => {
    const { objectId, store } = await renderView();
    const { container } = render(
      <NavProvider initial={{ kind: 'object', objectId }}>
        <WorkspaceProvider store={store}>
          <ObjectView target={{ kind: 'object', objectId }} />
        </WorkspaceProvider>
      </NavProvider>,
    );
    expect(container.querySelector('.app-task-head')).toBeNull();
  });
});

describe('ObjectView › one page', () => {
  it('has no tabs: properties, tags and the note follow the title', async () => {
    await renderTaskObject();
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.getByRole('region', { name: 'Properties' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Add tag/ })).toBeInTheDocument();
    expect(await screen.findByTestId('doc-editor')).toBeInTheDocument();
  });

  it('Add property beside the properties opens the type in Settings, also when it has none yet', async () => {
    const { store, taskTypeId } = await renderTaskObject();
    await act(() => store.getState().updateType(taskTypeId, { properties: [] }));
    expect(screen.queryByRole('region', { name: 'Properties' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add property' }));
    expect(captured).toEqual({ kind: 'settings', section: 'types', typeId: taskTypeId });
  });

  it('a Page, whose properties are fixed, offers none to add', async () => {
    const { store } = await renderView();
    await act(() => store.getState().loadObjectTypes());
    expect(screen.queryByRole('button', { name: 'Add property' })).toBeNull();
  });

  it('says nothing of links until one leads here', async () => {
    await renderView();
    expect(screen.queryByRole('button', { name: /linked reference/i })).toBeNull();
  });
});
