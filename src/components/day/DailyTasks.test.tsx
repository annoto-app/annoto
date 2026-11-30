import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider, useNav } from '../../stores/NavContext';
import type { ViewTarget } from '../../lib/nav/target';
import type { ProseMirrorJSON } from '../../types/domain';
import { DailyTasks } from './DailyTasks';
import { todayIso, addDays } from '../../lib/date/day';

// ── doc helpers ───────────────────────────────────────────────────────────────

function todoDoc(text: string, dueDate?: string): ProseMirrorJSON {
  // When a dueDate is supplied we embed a `dueDate` inline node inside the
  // taskItem's paragraph — that's how extractTodos reads the date (via
  // firstDueDateInItem which scans child nodes, not attrs).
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

function todoDocDone(text: string): ProseMirrorJSON {
  return {
    type: 'doc',
    content: [
      {
        type: 'taskList',
        content: [
          {
            type: 'taskItem',
            attrs: { id: `tid-done-${text}`, checked: true, state: 'done' },
            content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
          },
        ],
      },
    ],
  };
}

// ── shared setup ──────────────────────────────────────────────────────────────

let captured: ViewTarget | null = null;
function NavProbe() { const nav = useNav(); captured = nav.currentTarget; return null; }

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const allTypes = await repos.objectTypes.findAll();
  const pageTypeId = allTypes.find((t) => t.name === 'Page')!.id;
  const dailyTypeId = allTypes.find((t) => t.name === 'Daily Note')!.id;
  const s = createWorkspaceStore(repos, pageTypeId);

  const today = todayIso();
  const yesterday = addDays(today, -1);

  // Create today's daily note object (title = today's ISO date)
  const dailyObj = await repos.objects.create({ typeId: dailyTypeId, title: today });

  // Create an overdue task in a different object (yesterday's daily note)
  const pastDailyObj = await repos.objects.create({ typeId: dailyTypeId, title: yesterday });
  await repos.objectDocs.save(pastDailyObj.id, todoDoc('overdue carried task'));

  // Create a task due today in another page object (not daily).
  // The dueDate node inside the taskItem tells extractTodos the date.
  const pageObj = await repos.objects.create({ typeId: pageTypeId, title: 'Project Alpha' });
  await repos.objectDocs.save(pageObj.id, todoDoc('due today from project', today));

  await s.getState().loadObjects();
  await s.getState().loadObjectTypes();
  await s.getState().loadTasks();

  return { s, dailyObj, pastDailyObj, pageObj, today, yesterday };
}

// ── tests ─────────────────────────────────────────────────────────────────────

describe('DailyTasks', () => {
  it('renders null when both groups are empty (no overdue, no due-today)', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const repos = createRepos(db);
    const allTypes = await repos.objectTypes.findAll();
    const pageTypeId = allTypes.find((t) => t.name === 'Page')!.id;
    const dailyTypeId = allTypes.find((t) => t.name === 'Daily Note')!.id;
    const s = createWorkspaceStore(repos, pageTypeId);

    const today = todayIso();
    const dailyObj = await repos.objects.create({ typeId: dailyTypeId, title: today });

    await s.getState().loadObjects();
    await s.getState().loadObjectTypes();
    await s.getState().loadTasks();

    const { container } = render(
      <NavProvider>
        <WorkspaceProvider store={s}>
          <DailyTasks dayIso={today} dailyObjectId={dailyObj.id} />
        </WorkspaceProvider>
      </NavProvider>,
    );
    expect(container.firstChild).toBeNull();
  });

  it('renders the "Carried over" group header when there are overdue tasks', async () => {
    const { s, dailyObj, today } = await setup();
    render(
      <NavProvider>
        <WorkspaceProvider store={s}>
          <DailyTasks dayIso={today} dailyObjectId={dailyObj.id} />
        </WorkspaceProvider>
      </NavProvider>,
    );
    expect(await screen.findByText(/carried over/i)).toBeInTheDocument();
    expect(screen.getByText('overdue carried task')).toBeInTheDocument();
  });

  it('renders the "Today" group header when there are due-today tasks from other objects', async () => {
    const { s, dailyObj, today } = await setup();
    render(
      <NavProvider>
        <WorkspaceProvider store={s}>
          <DailyTasks dayIso={today} dailyObjectId={dailyObj.id} />
        </WorkspaceProvider>
      </NavProvider>,
    );
    expect(await screen.findByText(/^today$/i)).toBeInTheDocument();
    expect(screen.getByText('due today from project')).toBeInTheDocument();
  });

  it('shows source chip for carried tasks and clicking it navigates to the source object', async () => {
    captured = null;
    const { s, dailyObj, pastDailyObj, today, yesterday } = await setup();

    render(
      <NavProvider>
        <NavProbe />
        <WorkspaceProvider store={s}>
          <DailyTasks dayIso={today} dailyObjectId={dailyObj.id} />
        </WorkspaceProvider>
      </NavProvider>,
    );

    await screen.findByText('overdue carried task');

    // Source chip is labeled with the source title (past daily note title = ISO date)
    const srcChip = screen.getByRole('button', { name: yesterday });
    fireEvent.click(srcChip);
    await waitFor(() => expect(captured).toEqual({ kind: 'object', objectId: pastDailyObj.id }));
  });

  it('shows source chip for dueToday tasks and clicking navigates to source object', async () => {
    captured = null;
    const { s, dailyObj, pageObj, today } = await setup();

    render(
      <NavProvider>
        <NavProbe />
        <WorkspaceProvider store={s}>
          <DailyTasks dayIso={today} dailyObjectId={dailyObj.id} />
        </WorkspaceProvider>
      </NavProvider>,
    );

    await screen.findByText('due today from project');
    // Source chip shows source title
    const srcChip = screen.getByText('Project Alpha');
    fireEvent.click(srcChip);
    await waitFor(() => expect(captured).toEqual({ kind: 'object', objectId: pageObj.id }));
  });

  it('cycling a carried task checkbox calls cycleTodo', async () => {
    const { s, dailyObj, today } = await setup();

    const cycleCalls: string[] = [];
    const origCycle = s.getState().cycleTodo.bind(s.getState());
    s.setState({
      cycleTodo: async (taskId: string) => {
        cycleCalls.push(taskId);
        return origCycle(taskId);
      },
    });

    render(
      <NavProvider>
        <WorkspaceProvider store={s}>
          <DailyTasks dayIso={today} dailyObjectId={dailyObj.id} />
        </WorkspaceProvider>
      </NavProvider>,
    );

    await screen.findByText('overdue carried task');
    const checkboxes = screen.getAllByRole('checkbox');
    fireEvent.click(checkboxes[0]);
    await waitFor(() => expect(cycleCalls.length).toBeGreaterThan(0));
  });

  it('done tasks are excluded — completing a carried task removes it from the group', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const repos = createRepos(db);
    const allTypes = await repos.objectTypes.findAll();
    const pageTypeId = allTypes.find((t) => t.name === 'Page')!.id;
    const dailyTypeId = allTypes.find((t) => t.name === 'Daily Note')!.id;
    const s = createWorkspaceStore(repos, pageTypeId);

    const today = todayIso();
    const yesterday = addDays(today, -1);
    const dailyObj = await repos.objects.create({ typeId: dailyTypeId, title: today });

    // Only a done task from yesterday
    const pastObj = await repos.objects.create({ typeId: dailyTypeId, title: yesterday });
    await repos.objectDocs.save(pastObj.id, todoDocDone('already done'));

    await s.getState().loadObjects();
    await s.getState().loadObjectTypes();
    await s.getState().loadTasks();

    const { container } = render(
      <NavProvider>
        <WorkspaceProvider store={s}>
          <DailyTasks dayIso={today} dailyObjectId={dailyObj.id} />
        </WorkspaceProvider>
      </NavProvider>,
    );
    // Done task excluded → both groups empty → null render
    expect(container.firstChild).toBeNull();
  });

  it('object-kind task in dueToday renders as a button navigating to its page', async () => {
    captured = null;
    const db = createTestClient();
    await runMigrations(db);
    const repos = createRepos(db);
    const allTypes = await repos.objectTypes.findAll();
    const pageTypeId = allTypes.find((t) => t.name === 'Page')!.id;
    const s = createWorkspaceStore(repos, pageTypeId);

    const today = todayIso();
    const dailyTypeId = allTypes.find((t) => t.name === 'Daily Note')!.id;
    const dailyObj = await repos.objects.create({ typeId: dailyTypeId, title: today });

    // Create a type with both a checkbox property (makes the object a task) AND
    // a date property (provides the effective due date used by loadTasks).
    const customType = await repos.objectTypes.create({ name: 'Task Page', icon: null, color: null });
    const checkboxDef = { id: 'ck-obj', name: 'Status', kind: 'checkbox' as const };
    const dateDef = { id: 'due-date', name: 'Due', kind: 'date' as const };
    await repos.objectTypes.update(customType.id, { properties: [checkboxDef, dateDef] });
    await s.getState().loadObjectTypes();

    // Create an object, set checkbox to 'open' (making it a task) and due = today.
    const objTask = await repos.objects.create({ typeId: customType.id, title: 'My Object Task' });
    await s.getState().loadObjects();
    await s.getState().setPropertyValue(objTask.id, checkboxDef.id, 'open');
    await s.getState().setPropertyValue(objTask.id, dateDef.id, today);
    await s.getState().loadTasks();

    render(
      <NavProvider>
        <NavProbe />
        <WorkspaceProvider store={s}>
          <DailyTasks dayIso={today} dailyObjectId={dailyObj.id} />
        </WorkspaceProvider>
      </NavProvider>,
    );

    // Object-kind tasks render as an ObjectRefChip (title text is the click target).
    const chip = await screen.findByText('My Object Task');
    fireEvent.click(chip);
    await waitFor(() => expect(captured).toEqual({ kind: 'object', objectId: objTask.id }));
  });

  it('todo rows expose a Promote action that dispatches annoto:promote-todo', async () => {
    const { s, dailyObj, today } = await setup();

    render(
      <NavProvider>
        <WorkspaceProvider store={s}>
          <DailyTasks dayIso={today} dailyObjectId={dailyObj.id} />
        </WorkspaceProvider>
      </NavProvider>,
    );

    await screen.findByText('overdue carried task');

    const events: string[] = [];
    const listener = (e: Event) => events.push((e as CustomEvent<{ taskId: string }>).detail.taskId);
    document.addEventListener('annoto:promote-todo', listener);
    // setup() also seeds a due-today todo, so both rows have a Promote action —
    // click the carried one (rendered first) and assert exactly one dispatch fired.
    const [promoteBtn] = await screen.findAllByRole('button', { name: 'Promote to task' });
    fireEvent.click(promoteBtn);
    document.removeEventListener('annoto:promote-todo', listener);
    expect(events).toHaveLength(1);
  });

  it('object-task rows render as a single chip (no duplicate source title) and no Promote', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const repos = createRepos(db);
    const allTypes = await repos.objectTypes.findAll();
    const dailyTypeId = allTypes.find((t) => t.name === 'Daily Note')!.id;
    const pageTypeId = allTypes.find((t) => t.name === 'Page')!.id;
    const s = createWorkspaceStore(repos, pageTypeId);

    const today = todayIso();
    const overdue = addDays(today, -1);
    const dailyObj = await repos.objects.create({ typeId: dailyTypeId, title: today });

    await s.getState().loadObjects();
    await s.getState().loadObjectTypes();

    // Task-shaped type: a status LABEL (Todo/Doing/Done) + a Deadline date —
    // mirrors src/stores/label-tasks.test.ts's setupWithStatusLabelType.
    const taskTypeId = await s.getState().createType({ name: 'Task' });
    await s.getState().updateType(taskTypeId, {
      properties: [
        { id: 'status', name: 'Status', kind: 'label', choices: ['Todo', 'Doing', 'Done'] },
        { id: 'deadline', name: 'Deadline', kind: 'date' },
      ],
    });
    await s.getState().loadObjectTypes();

    const objectId = await s.getState().createObject(taskTypeId);
    await s.getState().renameObject(objectId, 'Buy groceries');
    await s.getState().setPropertyValue(objectId, 'status', 'Todo');
    await s.getState().setPropertyValue(objectId, 'deadline', overdue);
    await s.getState().loadTasks();

    render(
      <NavProvider>
        <WorkspaceProvider store={s}>
          <DailyTasks dayIso={today} dailyObjectId={dailyObj.id} />
        </WorkspaceProvider>
      </NavProvider>,
    );

    expect(await screen.findAllByText('Buy groceries')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Promote to task' })).toBeNull();
  });
});
