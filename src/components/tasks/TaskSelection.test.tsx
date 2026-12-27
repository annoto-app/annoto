import { describe, it, expect, afterEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore, type WorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider } from '../../stores/NavContext';
import { todoBlock } from '../../lib/feed/todo';
import { addDays, todayIso } from '../../lib/date/day';
import { CollectionRoute } from '../collection/CollectionRoute';
import { runToastAction, useToasts } from '../toast/toastStore';

const today = todayIso();
const NAMES = ['Book the venue', 'Order seeds', 'Reply to Maya'];
const ROW = 40;

async function setup(): Promise<WorkspaceStore> {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const page = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, page);
  const st = store.getState;
  await st().loadObjectTypes();
  const id = await st().createObject(page, 'Plan');
  await st().saveDoc(id, { type: 'doc', content: NAMES.map((text) => todoBlock({ text, url: null, date: today }, today)) });
  await st().loadObjects();
  await st().loadTasks();
  await st().loadCollectionDefs();
  render(<WorkspaceProvider store={store}><NavProvider><CollectionRoute defId="tasks" /></NavProvider></WorkspaceProvider>);
  return store;
}

const rows = () => [...document.querySelectorAll<HTMLElement>('.app-srow[data-move]')];
const title = (name: string) => screen.getByRole('button', { name });
const picked = () => rows().filter((r) => r.hasAttribute('data-selected')).map((r) => r.querySelector('.app-srow__t')!.textContent);
const bar = () => screen.queryByRole('toolbar', { name: 'Selected to-dos' });
const act_ = (name: RegExp) => fireEvent.click(within(bar()!).getByRole('button', { name }));
const states = (s: WorkspaceStore) => s.getState().tasks.map((t) => [t.text, t.state, t.date]);
const undo = () => act(async () => { runToastAction(useToasts.getState().toasts.find((t) => t.action)!.id); });
const said = () => useToasts.getState().toasts.map((t) => t.text);

/** Rows one under the other, so a pointer's height says which one it is on. */
function layOut(): void {
  rows().forEach((row, i) => { row.getBoundingClientRect = () => ({ top: i * ROW, bottom: (i + 1) * ROW, left: 0, right: 400, width: 400, height: ROW }) as DOMRect; });
}

afterEach(() => act(() => useToasts.setState({ toasts: [] })));

describe('selecting many to-dos', () => {
  it('⌘ or Ctrl+click picks and drops one, Shift+click takes the run, without opening any', async () => {
    await setup();
    fireEvent.click(title('Book the venue'), { metaKey: true });
    expect(picked()).toEqual(['Book the venue']);
    fireEvent.click(title('Reply to Maya'), { shiftKey: true });
    expect(picked()).toEqual(NAMES);
    fireEvent.click(title('Order seeds'), { ctrlKey: true });
    expect(picked()).toEqual(['Book the venue', 'Reply to Maya']);
    expect(screen.getByText('2 to-dos selected')).toBeInTheDocument();
    expect(title('Reply to Maya')).toHaveAccessibleDescription('Selected');
    expect(title('Order seeds')).not.toHaveAccessibleDescription();
    expect(title('Reply to Maya').closest('.app-srow')!.querySelector('input')).toHaveAccessibleDescription('Selected');
  });

  it('marks where a block of neighbours starts and ends', async () => {
    await setup();
    fireEvent.click(title('Book the venue'), { metaKey: true });
    fireEvent.click(title('Order seeds'), { metaKey: true });
    expect(rows().map((r) => [r.hasAttribute('data-sel-first'), r.hasAttribute('data-sel-last')])).toEqual([[true, false], [false, true], [false, false]]);
  });

  it('a plain click or Esc lets go', async () => {
    await setup();
    fireEvent.click(title('Book the venue'), { metaKey: true });
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(bar()).toBeNull();
    fireEvent.click(title('Book the venue'), { metaKey: true });
    fireEvent.click(document.querySelector('.app-agenda__h')!);
    expect(picked()).toEqual([]);
  });

  it('Shift+arrows extend from the focused row, ⌘A or Ctrl+A takes all', async () => {
    await setup();
    title('Book the venue').focus();
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown', shiftKey: true });
    expect(picked()).toEqual(['Book the venue', 'Order seeds']);
    expect(title('Order seeds')).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp', shiftKey: true });
    expect(picked()).toEqual(['Book the venue']);
    fireEvent.keyDown(document.activeElement!, { key: 'a', metaKey: true, ctrlKey: true });
    expect(picked()).toEqual(NAMES);
  });

  it('a drag across rows takes them; one that stays on a row\'s words is left alone', async () => {
    await setup();
    layOut();
    const at = (name: string) => ({ clientX: 20, clientY: NAMES.indexOf(name) * ROW + 20, button: 0 });
    fireEvent.pointerDown(title('Book the venue'), at('Book the venue'));
    fireEvent.pointerMove(title('Book the venue'), { ...at('Book the venue'), clientX: 120 });
    fireEvent.pointerUp(title('Book the venue'));
    expect(picked()).toEqual([]);

    fireEvent.pointerDown(title('Book the venue'), at('Book the venue'));
    fireEvent.pointerMove(title('Reply to Maya'), at('Reply to Maya'));
    fireEvent.pointerMove(title('Order seeds'), at('Order seeds'));
    fireEvent.pointerUp(title('Order seeds'));
    expect(picked()).toEqual(['Book the venue', 'Order seeds']);
    // The click the drag ends in opens nothing and keeps the selection.
    fireEvent.click(title('Order seeds'));
    expect(picked()).toHaveLength(2);
  });

  it('finishes them together, with one Undo that puts every one back', async () => {
    const store = await setup();
    const before = states(store);
    fireEvent.click(title('Book the venue'), { metaKey: true });
    fireEvent.click(title('Reply to Maya'), { metaKey: true });
    act_(/^Done$/);
    expect(bar()).toBeNull();
    await waitFor(() => expect(said()).toEqual(['2 done']));
    expect(states(store).filter(([, state]) => state === 'done')).toHaveLength(2);
    await undo();
    await waitFor(() => expect(states(store)).toEqual(before));
  });

  it('moves them to tomorrow with the bar or with S, and ⌘Z takes it back', async () => {
    const store = await setup();
    const before = states(store);
    fireEvent.click(title('Book the venue'), { metaKey: true });
    act_(/^Tomorrow$/);
    await waitFor(() => expect(said()).toEqual(['1 moved to tomorrow']));
    fireEvent.click(title('Order seeds'), { metaKey: true });
    fireEvent.keyDown(document.body, { key: 's' });
    await waitFor(() => expect(store.getState().tasks.filter((t) => t.date === addDays(today, 1))).toHaveLength(2));
    await waitFor(() => expect(said()).toEqual(['1 moved to tomorrow']));
    await act(async () => { fireEvent.keyDown(document.body, { key: 'z', metaKey: true }); });
    await waitFor(() => expect(states(store).filter(([, , date]) => date === today)).toHaveLength(before.length - 1));
  });

  it('leaves the letters to an open menu', async () => {
    const store = await setup();
    const before = states(store);
    fireEvent.click(title('Book the venue'), { metaKey: true });
    render(<div role="menu"><button type="button" role="menuitem">Rename</button></div>);
    const said_ = said();
    for (const key of ['e', 't', 's']) fireEvent.keyDown(screen.getByRole('menuitem', { name: 'Rename' }), { key });
    await act(async () => {});
    expect(bar()).not.toBeNull();
    expect([states(store), said()]).toEqual([before, said_]);
  });

  it('says so when some could not be changed', async () => {
    const store = await setup();
    store.setState({ editTasks: async (edits) => ({ back: edits.slice(0, 1), failed: edits.length - 1 }) });
    title('Book the venue').focus();
    fireEvent.click(title('Book the venue'), { metaKey: true });
    fireEvent.keyDown(document.body, { key: 'a', metaKey: true, ctrlKey: true });
    act_(/^Done$/);
    await waitFor(() => expect(said()).toEqual(['1 done', "2 to-dos couldn't be changed"]));
  });
});
