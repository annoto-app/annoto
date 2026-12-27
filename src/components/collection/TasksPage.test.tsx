import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore, type WorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider } from '../../stores/NavContext';
import { todoBlock } from '../../lib/feed/todo';
import { addDays, todayIso } from '../../lib/date/day';
import { LEAVE_MS } from '../task-row/useLeavingTasks';
import { CollectionRoute } from './CollectionRoute';

const today = todayIso();

async function setup(todos: { text: string; date: string | null }[] = []): Promise<WorkspaceStore> {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const page = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, page);
  const st = store.getState;
  await st().loadObjectTypes();
  if (todos.length) {
    const id = await st().createObject(page, 'Plan');
    await st().saveDoc(id, { type: 'doc', content: todos.map((t) => todoBlock({ ...t, url: null }, today)) });
  }
  await st().loadObjects();
  await st().loadTasks();
  await st().loadCollectionDefs();
  render(<WorkspaceProvider store={store}><NavProvider><CollectionRoute defId="tasks" /></NavProvider></WorkspaceProvider>);
  return store;
}
const field = () => screen.getByRole('textbox', { name: 'Add a to-do' });
const section = (name: string) => [...document.querySelectorAll<HTMLElement>('.app-agenda__sec')].find((s) => s.querySelector('.app-agenda__h')?.textContent?.startsWith(name)) ?? null;

afterEach(() => vi.useRealTimers());

describe('the Tasks page', () => {
  it('adds a to-do to today\'s note, with the date typed after !', async () => {
    const store = await setup();
    expect(screen.getByText('No to-dos yet')).toBeInTheDocument();
    fireEvent.change(field(), { target: { value: 'Call Ada !tomorrow 9am' } });
    fireEvent.keyDown(field(), { key: 'Enter' });
    await waitFor(() => expect(store.getState().tasks).toHaveLength(1));
    expect(store.getState().tasks[0]).toMatchObject({ text: 'Call Ada', date: addDays(today, 1), time: '09:00', sourceTitle: today });
    expect(field()).toHaveValue('');
    await waitFor(() => expect(document.querySelector('.tasks-add [role=status]')).toHaveTextContent(/Added .*9.00/));
    await waitFor(() => expect(within(section('Upcoming')!).getByText('Call Ada')).toBeInTheDocument());
  });

  it('gives the words back when the to-do could not be saved', async () => {
    const store = await setup();
    store.setState({ captureBlock: () => Promise.reject(new Error('disk full')) });
    fireEvent.change(field(), { target: { value: 'Call Ada' } });
    fireEvent.keyDown(field(), { key: 'Enter' });
    await waitFor(() => expect(field()).toHaveValue('Call Ada'));
  });

  it('N focuses the field, also with a card on screen that is not a modal; an n in a menu or a dialog does not', async () => {
    await setup([{ text: 'Reply to Maya', date: today }]);
    // The reminders card stays in a corner until it is answered.
    const card = document.body.appendChild(document.createElement('div'));
    card.setAttribute('role', 'dialog');
    const inside = card.appendChild(document.createElement('button'));
    fireEvent.keyDown(inside, { key: 'n' });
    expect(field()).not.toHaveFocus();
    fireEvent.keyDown(document.body, { key: 'n' });
    expect(field()).toHaveFocus();
    card.remove();
  });

  it('counts what is open for today, and offers no way to rename or delete the page', async () => {
    const store = await setup([{ text: 'Reply to Maya', date: today }, { text: 'Send the report', date: today }, { text: 'Book the venue', date: null }]);
    await act(() => store.getState().setTaskState(store.getState().tasks[0].taskId, 'done'));
    expect(screen.getByRole('main', { name: 'Tasks' }).querySelector('.app-topbar .app-count')).toHaveTextContent('1');
    expect(screen.queryByRole('textbox', { name: 'Collection name' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'View options' }));
    expect(screen.queryByRole('button', { name: 'Delete collection' })).toBeNull();
    expect(await store.getState().deleteCollectionDef('tasks')).toBeNull();
    expect(store.getState().collectionDefs.some((d) => d.id === 'tasks')).toBe(true);
  });

  it('holds a to-do just ticked in its place, then moves it to Done; the last one of today says so', async () => {
    const store = await setup([{ text: 'Reply to Maya', date: today }, { text: 'Order seeds', date: addDays(today, 3) }]);
    const id = store.getState().tasks.find((t) => t.text === 'Reply to Maya')!.taskId;
    await act(() => store.getState().setTaskState(id, 'doing'));
    expect(screen.queryByText('Nothing left for today')).toBeNull();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    fireEvent.click(within(section('Today')!).getByRole('checkbox'));
    await vi.waitFor(() => expect(store.getState().tasks.find((t) => t.taskId === id)!.state).toBe('done'));
    await act(async () => {});
    expect(within(section('Today')!).getByText('Reply to Maya').closest('.app-srow')).toHaveClass('app-srow--leave');
    expect(section('Done')).toBeNull();
    act(() => vi.advanceTimersByTime(LEAVE_MS));
    expect(section('Today')).toBeNull();
    expect(within(section('Done')!).getByText('Reply to Maya')).toBeInTheDocument();
    expect(screen.getByText('Nothing left for today')).toBeInTheDocument();
  });
});
