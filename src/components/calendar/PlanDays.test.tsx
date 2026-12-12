import { beforeEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider } from '../../stores/NavContext';
import { addDays, todayIso } from '../../lib/date/day';
import { pillAttrs } from '../../lib/editor/repeatTodo';
import type { ProseMirrorJSON } from '../../types/domain';
import { CalendarView } from './CalendarView';
import { Toaster } from '../toast/Toaster';
import { useToasts } from '../toast/toastStore';

// The Plan: the Calendar's Day view with the to-dos to plan beside it. The day in view is tomorrow, so the next free
// time is looked for from 9:00 and does not depend on the clock.
const DAY = addDays(todayIso(), 1);

const todo = (id: string, text: string, pill?: Record<string, unknown>, state = 'open'): ProseMirrorJSON => ({
  type: 'taskItem',
  attrs: { id, state, checked: state === 'done' },
  content: [{ type: 'paragraph', content: [{ type: 'text', text }, ...(pill ? [{ type: 'text', text: ' ' }, { type: 'dueDate', attrs: pill }] : [])] }],
});

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  const page = await store.getState().createObject(pageTypeId, 'Launch');
  await store.getState().replaceDoc(page, { type: 'doc', content: [{ type: 'taskList', content: [
    todo('write', 'Write the review', { date: DAY, label: '' }),
    todo('ada', 'Call Ada', pillAttrs(DAY, '', null, '09:00', 45)),
    todo('old', 'Send the deck', pillAttrs(DAY, '', null, '14:00', 30), 'done'),
  ] }] });
  await store.getState().loadObjects();
  await store.getState().loadTasks();
  render(
    <NavProvider>
      <WorkspaceProvider store={store}>
        <CalendarView target={{ kind: 'calendar', mode: 'day', date: DAY }} />
        <Toaster />
      </WorkspaceProvider>
    </NavProvider>,
  );
  return { store };
}

type Store = Awaited<ReturnType<typeof setup>>['store'];
const task = (store: Store, id: string) => store.getState().tasks.find((t) => t.taskId === id)!;
const block = (name: RegExp) => screen.getByRole('group', { name });
const list = () => screen.getByRole('complementary', { name: 'To plan' });

/** Gives elements the size and place they would have on screen (jsdom lays nothing out). */
function rect(el: Element, r: { left: number; top: number; width: number; height: number }) {
  el.getBoundingClientRect = () => ({ ...r, x: r.left, y: r.top, right: r.left + r.width, bottom: r.top + r.height, toJSON: () => ({}) }) as DOMRect;
}

describe('the Plan', () => {
  beforeEach(() => {
    localStorage.clear();
    useToasts.setState({ toasts: [] });
  });

  it('shows planned to-dos as blocks, done ones too, and the others in To plan', async () => {
    await setup();
    expect(await screen.findByRole('group', { name: /^Call Ada, 9:00/ })).toBeInTheDocument();
    expect(block(/^Send the deck, .*, done$/)).toBeInTheDocument();
    expect(within(list()).getByRole('button', { name: /Write the review/ })).toBeInTheDocument();
    expect(within(list()).queryByRole('button', { name: /Call Ada/ })).toBeNull();
  });

  it('a to-do pressed in To plan goes in the next free time, and its block takes focus', async () => {
    const { store } = await setup();
    fireEvent.click(await within(list()).findByRole('button', { name: /Write the review/ }));
    await waitFor(() => expect(task(store, 'write')).toMatchObject({ date: DAY, time: '09:45', duration: 30 }));
    await waitFor(() => expect(block(/^Write the review, 9:45/)).toHaveFocus());
    expect(screen.getByLabelText('Notifications')).toHaveTextContent(/Planned: Tomorrow, 9:45/);
  });

  it('arrows move a block 15 minutes, Shift+arrows change how long, and Undo puts it back where it was first', async () => {
    const { store } = await setup();
    const ada = await screen.findByRole('group', { name: /^Call Ada/ });
    fireEvent.keyDown(ada, { key: 'ArrowDown' });
    await waitFor(() => expect(task(store, 'ada').time).toBe('09:15'));
    fireEvent.keyDown(block(/^Call Ada/), { key: 'ArrowDown' });
    await waitFor(() => expect(task(store, 'ada').time).toBe('09:30'));
    fireEvent.keyDown(block(/^Call Ada/), { key: 'ArrowDown', shiftKey: true });
    await waitFor(() => expect(task(store, 'ada')).toMatchObject({ time: '09:30', duration: 60 }));
    await screen.findByText(/Resized: Tomorrow/);
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    await waitFor(() => expect(task(store, 'ada')).toMatchObject({ date: DAY, time: '09:00', duration: 45 }));
  });

  it('Delete takes a block off the day, back to To plan on its day; Enter ticks one', async () => {
    const { store } = await setup();
    fireEvent.keyDown(await screen.findByRole('group', { name: /^Call Ada/ }), { key: 'Delete' });
    await waitFor(() => expect(task(store, 'ada')).toMatchObject({ date: DAY, time: null, duration: null }));
    await waitFor(() => expect(within(list()).getByRole('button', { name: /Call Ada/ })).toHaveFocus());
    expect(screen.getByLabelText('Notifications')).toHaveTextContent('Back on the list');

    fireEvent.keyDown(block(/^Send the deck/), { key: 'Enter' });
    await waitFor(() => expect(task(store, 'old').state).toBe('open'));
  });

  it('Right moves a block to the next day, and the Day view follows it', async () => {
    const { store } = await setup();
    fireEvent.keyDown(await screen.findByRole('group', { name: /^Call Ada/ }), { key: 'ArrowRight' });
    await waitFor(() => expect(task(store, 'ada')).toMatchObject({ date: addDays(DAY, 1), time: '09:00', duration: 45 }));
    await waitFor(() => expect(block(/^Call Ada/)).toHaveFocus());
    expect(document.querySelector(`[data-plan-day="${addDays(DAY, 1)}"]`)).not.toBeNull();
  });

  it('a row dragged onto the day is planned where it is dropped; a block dragged onto the list goes back', async () => {
    const { store } = await setup();
    const row = await within(list()).findByRole('button', { name: /Write the review/ });
    const column = document.querySelector(`[data-plan-day="${DAY}"]`)!;
    rect(column, { left: 100, top: 0, width: 400, height: 24 * 48 });
    rect(list(), { left: 600, top: 0, width: 300, height: 800 });

    fireEvent.pointerDown(row, { button: 0, clientX: 700, clientY: 100 });
    fireEvent.pointerMove(window, { clientX: 650, clientY: 120 });
    fireEvent.pointerMove(window, { clientX: 300, clientY: 13 * 48 + 5 });
    expect(document.querySelector('.plan-block--ghost')).toHaveTextContent(/1:00/);
    fireEvent.pointerUp(window, { clientX: 300, clientY: 13 * 48 + 5 });
    await waitFor(() => expect(task(store, 'write')).toMatchObject({ date: DAY, time: '13:00', duration: 30 }));

    const ada = block(/^Call Ada/);
    fireEvent.pointerDown(ada, { button: 0, clientX: 300, clientY: 9 * 48 + 10 });
    fireEvent.pointerMove(window, { clientX: 500, clientY: 300 });
    fireEvent.pointerMove(window, { clientX: 700, clientY: 300 });
    expect(list()).toHaveClass('is-drop');
    fireEvent.pointerUp(window, { clientX: 700, clientY: 300 });
    await waitFor(() => expect(task(store, 'ada')).toMatchObject({ time: null }));
  });

  it('a block\'s bottom edge changes how long it takes, in 15-minute steps', async () => {
    const { store } = await setup();
    const ada = await screen.findByRole('group', { name: /^Call Ada/ });
    rect(document.querySelector(`[data-plan-day="${DAY}"]`)!, { left: 100, top: 0, width: 400, height: 24 * 48 });
    const grip = ada.querySelector('.plan-block__grip')!;
    fireEvent.pointerDown(grip, { button: 0, clientX: 300, clientY: 9.75 * 48 });
    fireEvent.pointerMove(window, { clientX: 300, clientY: 10.2 * 48 });
    fireEvent.pointerUp(window, { clientX: 300, clientY: 10.2 * 48 });
    await waitFor(() => expect(task(store, 'ada')).toMatchObject({ time: '09:00', duration: 75 }));
  });

  it('Escape drops a drag where it started', async () => {
    const { store } = await setup();
    const ada = await screen.findByRole('group', { name: /^Call Ada/ });
    rect(document.querySelector(`[data-plan-day="${DAY}"]`)!, { left: 100, top: 0, width: 400, height: 24 * 48 });
    fireEvent.pointerDown(ada, { button: 0, clientX: 300, clientY: 9 * 48 });
    fireEvent.pointerMove(window, { clientX: 300, clientY: 15 * 48 });
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.pointerUp(window, { clientX: 300, clientY: 15 * 48 });
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(task(store, 'ada').time).toBe('09:00');
  });

  it('a failed write puts the to-do back and says so', async () => {
    const { store } = await setup();
    store.setState({ setTodoDue: async () => { store.setState({ error: 'disk full' }); } });
    fireEvent.click(await within(list()).findByRole('button', { name: /Write the review/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Couldn.t change it/);
    expect(within(list()).getByRole('button', { name: /Write the review/ })).toBeInTheDocument();
  });

  it('P hides and shows To plan, and the choice stays', async () => {
    await setup();
    await screen.findByRole('complementary', { name: 'To plan' });
    fireEvent.keyDown(window, { key: 'p' });
    expect(screen.queryByRole('complementary', { name: 'To plan' })).toBeNull();
    expect(localStorage.getItem('annoto-plan-panel')).toBe('hidden');
    fireEvent.click(screen.getByRole('button', { name: 'Show To plan' }));
    expect(screen.getByRole('complementary', { name: 'To plan' })).toBeInTheDocument();
  });
});
