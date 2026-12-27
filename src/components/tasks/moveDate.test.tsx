import { beforeEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ProseMirrorJSON } from '../../types/domain';
import { addDays, shortDate, todayIso } from '../../lib/date/day';
import { createTestClient } from '../../lib/db/testClient';
import { createRepos } from '../../lib/db/index';
import { runMigrations } from '../../lib/db/migrations';
import { extractTodos } from '../../lib/editor/doc';
import { formatDueLabel } from '../../lib/tasks/format';
import { NavProvider } from '../../stores/NavContext';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { CollectionRoute } from '../collection/CollectionRoute';
import { Toaster } from '../toast/Toaster';
import { useToasts } from '../toast/toastStore';

const LONG_AGO = '2024-03-05';
const todo = (text: string) => ({ type: 'taskItem', attrs: { id: text, state: 'open', checked: false }, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
const todos: ProseMirrorJSON = { type: 'doc', content: [{ type: 'taskList', content: [todo('Buy stamps'), todo('Call the bank')] }] };

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const all = await repos.objectTypes.findAll();
  const [page, daily] = ['Page', 'Daily Note'].map((n) => all.find((t) => t.name === n)!.id);
  const day = (await repos.objects.create({ typeId: daily, title: LONG_AGO })).id;
  await repos.objectDocs.save(day, todos);
  const store = createWorkspaceStore(repos, page);
  await store.getState().loadObjectTypes();
  await store.getState().loadObjects();
  await store.getState().loadTasks();
  await store.getState().loadCollectionDefs();
  render(<WorkspaceProvider store={store}><NavProvider><CollectionRoute defId="tasks" /><Toaster /></NavProvider></WorkspaceProvider>);
  const stored = async () => extractTodos((await repos.objectDocs.get(day))!).find((t) => t.taskId === 'Buy stamps')!.date;
  return { store, stored };
}
const dateOf = (text: string) => screen.getByText(text).closest('li')!.querySelector<HTMLButtonElement>('.date-btn')!;
const field = () => screen.getByRole('textbox', { name: /Due date/ });

beforeEach(() => useToasts.setState({ toasts: [] }));

describe('a date changed where it is read', () => {
  it('shows the typed day in the row, and Esc puts the old words back', async () => {
    const { stored } = await setup();
    const button = dateOf('Buy stamps');
    const before = button.textContent;
    button.focus();
    fireEvent.click(button);
    fireEvent.change(field(), { target: { value: 'tomorrow' } });
    expect(button.textContent).toContain(formatDueLabel(addDays(todayIso(), 1), todayIso()));
    fireEvent.keyDown(field(), { key: 'Escape' });
    expect(button.textContent).toBe(before);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(button).toHaveFocus();
    expect(await stored()).toBeNull();
  });

  it('moves the to-do on Enter, says so, and Undo takes it back', async () => {
    const { stored } = await setup();
    fireEvent.click(dateOf('Buy stamps'));
    fireEvent.change(field(), { target: { value: 'in 3 weeks' } });
    await act(async () => { fireEvent.keyDown(field(), { key: 'Enter' }); });
    const to = addDays(todayIso(), 21);
    await waitFor(async () => expect(await stored()).toBe(to));
    expect(screen.getByText(`Moved to ${shortDate(to)}`)).toBeInTheDocument();
    await waitFor(() => expect(dateOf('Buy stamps')).toHaveTextContent(formatDueLabel(to, todayIso())));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /Undo/ })));
    await waitFor(async () => expect(await stored()).toBeNull());
  });

  it('says nothing when the day is the one it had', async () => {
    await setup();
    fireEvent.click(dateOf('Buy stamps'));
    await act(async () => { fireEvent.keyDown(field(), { key: 'Enter' }); });
    expect(useToasts.getState().toasts).toEqual([]);
  });
});
