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
import { OverdueCard } from './OverdueCard';
import { todayIso, addDays } from '../../lib/date/day';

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
  const dailyObj = await repos.objects.create({ typeId: dailyTypeId, title: today });

  return { repos, s, dailyObj, pageTypeId, dailyTypeId, today, yesterday };
}

function mount(s: ReturnType<typeof createWorkspaceStore>, dayIso: string, dailyObjectId: string) {
  return render(
    <NavProvider>
      <NavProbe />
      <WorkspaceProvider store={s}>
        <OverdueCard dayIso={dayIso} dailyObjectId={dailyObjectId} />
      </WorkspaceProvider>
    </NavProvider>,
  );
}

describe('OverdueCard', () => {
  it('renders null when nothing is overdue (a due-today task is not overdue)', async () => {
    const { repos, s, dailyObj, pageTypeId, today } = await setup();
    const pageObj = await repos.objects.create({ typeId: pageTypeId, title: 'Project Alpha' });
    await repos.objectDocs.save(pageObj.id, todoDoc('due today from project', today));
    await s.getState().loadObjects();
    await s.getState().loadObjectTypes();
    await s.getState().loadTasks();

    const { container } = mount(s, today, dailyObj.id);
    expect(container.querySelector('.day-railsec--ovd')).toBeNull();
    expect(container.firstChild).toBeNull();
  });

  it('shows the Overdue header with count and the carried task', async () => {
    const { repos, s, dailyObj, dailyTypeId, today, yesterday } = await setup();
    const pastDaily = await repos.objects.create({ typeId: dailyTypeId, title: yesterday });
    await repos.objectDocs.save(pastDaily.id, todoDoc('overdue carried task'));
    await s.getState().loadObjects();
    await s.getState().loadObjectTypes();
    await s.getState().loadTasks();

    mount(s, today, dailyObj.id);
    expect(await screen.findByText('Overdue')).toBeInTheDocument();
    expect(screen.getByText('1')).toBeInTheDocument();
    expect(screen.getByText('overdue carried task')).toBeInTheDocument();
  });

  it('cycling the checkbox calls cycleTodo; the source chip navigates', async () => {
    captured = null;
    const { repos, s, dailyObj, dailyTypeId, today, yesterday } = await setup();
    const pastDaily = await repos.objects.create({ typeId: dailyTypeId, title: yesterday });
    await repos.objectDocs.save(pastDaily.id, todoDoc('overdue carried task'));
    await s.getState().loadObjects();
    await s.getState().loadObjectTypes();
    await s.getState().loadTasks();

    const cycleCalls: string[] = [];
    const origCycle = s.getState().cycleTodo.bind(s.getState());
    s.setState({
      cycleTodo: async (taskId: string) => {
        cycleCalls.push(taskId);
        return origCycle(taskId);
      },
    });

    mount(s, today, dailyObj.id);
    await screen.findByText('overdue carried task');

    fireEvent.click(screen.getByRole('checkbox'));
    await waitFor(() => expect(cycleCalls.length).toBe(1));

    fireEvent.click(screen.getByRole('button', { name: yesterday }));
    await waitFor(() => expect(captured).toEqual({ kind: 'object', objectId: pastDaily.id }));
  });

  it('todo rows expose a Promote action that dispatches annoto:promote-todo', async () => {
    const { repos, s, dailyObj, dailyTypeId, today, yesterday } = await setup();
    const pastDaily = await repos.objects.create({ typeId: dailyTypeId, title: yesterday });
    await repos.objectDocs.save(pastDaily.id, todoDoc('overdue carried task'));
    await s.getState().loadObjects();
    await s.getState().loadObjectTypes();
    await s.getState().loadTasks();

    mount(s, today, dailyObj.id);
    await screen.findByText('overdue carried task');

    const events: string[] = [];
    const listener = (e: Event) => events.push((e as CustomEvent<{ taskId: string }>).detail.taskId);
    document.addEventListener('annoto:promote-todo', listener);
    fireEvent.click(screen.getByRole('button', { name: 'Promote to task' }));
    document.removeEventListener('annoto:promote-todo', listener);
    expect(events).toHaveLength(1);
  });
});
