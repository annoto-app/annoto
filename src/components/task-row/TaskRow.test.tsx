import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import type { TaskItem } from '../../lib/tasks/types';
import { TaskRow } from './TaskRow';

const TODAY = '2026-07-04';

function todoTask(over: Partial<TaskItem> = {}): TaskItem {
  return {
    taskId: 't1', objectId: 'src-1', text: 'reply to Marco', state: 'open',
    date: '2026-07-01', kind: 'todo', sourceTitle: 'Daily 2026-07-01', sourceTypeId: 'daily',
    ...over,
  };
}

async function setupStore() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const s = createWorkspaceStore(repos, pageTypeId);
  await s.getState().loadObjects();
  await s.getState().loadObjectTypes();
  return { s, repos, pageTypeId };
}

function renderRow(store: Awaited<ReturnType<typeof setupStore>>['s'], props: Partial<Parameters<typeof TaskRow>[0]> & { task: TaskItem }) {
  return render(
    <WorkspaceProvider store={store}>
      <TaskRow todayStr={TODAY} onCycle={() => {}} onSelect={() => {}} {...props} />
    </WorkspaceProvider>,
  );
}

describe('TaskRow — todo kind', () => {
  it('marks a repeating to-do with the repeat glyph, named by its rule', async () => {
    const { s } = await setupStore();
    renderRow(s, { task: todoTask({ date: '2026-07-06', repeat: 'FREQ=WEEKLY;BYDAY=MO' }) });
    expect(screen.getByRole('img', { name: 'Every Monday' })).toBeTruthy();
  });

  it('says a to-do\'s time after its day', async () => {
    const { s } = await setupStore();
    renderRow(s, { task: todoTask({ date: '2026-07-06', time: '18:30' }) });
    expect(screen.getByText(/^Jul 6 (6|18).30/)).toBeTruthy();
  });

  it('a plain to-do has no repeat glyph', async () => {
    const { s } = await setupStore();
    renderRow(s, { task: todoTask() });
    expect(screen.queryByRole('img', { name: /Every/ })).toBeNull();
  });

  it('renders plain text, source chip, and due badge', async () => {
    const { s } = await setupStore();
    renderRow(s, { task: todoTask() });
    expect(screen.getByText('reply to Marco')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Daily 2026-07-01' })).toBeInTheDocument();
    // overdue date renders a badge (formatDueLabel output)
    expect(screen.getByText('Jul 1')).toBeInTheDocument();
  });

  it('colours the due badge by how late it is: red only when overdue', async () => {
    const { s } = await setupStore();
    const { rerender } = renderRow(s, { task: todoTask() });
    expect(screen.getByText('Jul 1').className).toContain('an-badge--danger');
    rerender(
      <WorkspaceProvider store={s}>
        <TaskRow task={{ ...todoTask(), date: TODAY }} todayStr={TODAY} onCycle={() => {}} onSelect={() => {}} />
      </WorkspaceProvider>,
    );
    expect(screen.getByText('Today').className).toContain('an-badge--accent');
  });

  it('shows the Promote action only when onPromote is provided, and calls it', async () => {
    const { s } = await setupStore();
    const onPromote = vi.fn();
    const { rerender } = renderRow(s, { task: todoTask(), onPromote });
    fireEvent.click(screen.getByRole('button', { name: 'Promote to task' }));
    expect(onPromote).toHaveBeenCalledWith('t1');
    rerender(
      <WorkspaceProvider store={s}>
        <TaskRow task={todoTask()} todayStr={TODAY} onCycle={() => {}} onSelect={() => {}} />
      </WorkspaceProvider>,
    );
    expect(screen.queryByRole('button', { name: 'Promote to task' })).toBeNull();
  });

  it('cycles via onCycle with the taskId', async () => {
    const { s } = await setupStore();
    const onCycle = vi.fn();
    renderRow(s, { task: todoTask(), onCycle });
    fireEvent.click(screen.getByRole('checkbox'));
    expect(onCycle).toHaveBeenCalledWith('t1');
  });
});

describe('TaskRow — object kind', () => {
  it('renders an object chip (opens via onSelect), NO source chip, NO promote', async () => {
    const { s, pageTypeId } = await setupStore();
    const objectId = await s.getState().createObject(pageTypeId);
    await s.getState().renameObject(objectId, 'Buy groceries');
    const onSelect = vi.fn();
    const task = todoTask({ taskId: 'obj:' + objectId, objectId, kind: 'object', text: 'Buy groceries', sourceTitle: 'Buy groceries' });
    renderRow(s, { task, onSelect, onPromote: vi.fn() });
    // exactly ONE occurrence of the title (the chip) — no duplicate source chip
    expect(screen.getAllByText('Buy groceries')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Promote to task' })).toBeNull();
    fireEvent.click(screen.getByText('Buy groceries'));
    expect(onSelect).toHaveBeenCalledWith(objectId);
  });

  it('hides the due badge when done', async () => {
    const { s, pageTypeId } = await setupStore();
    const objectId = await s.getState().createObject(pageTypeId);
    await s.getState().renameObject(objectId, 'Done thing');
    const task = todoTask({ taskId: 'obj:' + objectId, objectId, kind: 'object', state: 'done', date: '2026-06-01' });
    renderRow(s, { task });
    expect(screen.queryByText(/Jun/)).toBeNull();
  });
});
