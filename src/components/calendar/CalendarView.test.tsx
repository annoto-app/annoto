import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider } from '../../stores/NavContext';
import { useNav } from '../../stores/NavContext';
import type { ViewTarget } from '../../lib/nav/target';
import { addDays, firstOfWeek, todayIso } from '../../lib/date/day';
import { setFirstWeekday } from '../../lib/date/firstWeekday';
import { weekOf } from '../../lib/review/week';
import type { CalendarClient } from '../../lib/calendar/client';
import type { Occurrence } from '../../lib/calendar/types';
import { toNodes } from '../../lib/mcp/blocks';
import { CalendarProvider } from '../../stores/CalendarContext';
import { createCalendarStore } from '../../stores/useCalendarStore';
import { CalendarView } from './CalendarView';
import { Toaster } from '../toast/Toaster';
import { useToasts } from '../toast/toastStore';

let captured: ViewTarget | null = null;
function NavProbe() { const nav = useNav(); captured = nav.currentTarget; return null; }

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const store = createWorkspaceStore(repos, pageTypeId);
  await store.getState().loadObjectTypes();
  const bookType = await store.getState().createType({ name: 'Book' });
  await store.getState().updateType(bookType, { properties: [{ id: 'due', name: 'Due', kind: 'date' }] });
  await store.getState().loadObjectTypes();
  const bookId = await store.getState().createObject(bookType);
  await store.getState().renameObject(bookId, 'Dune');
  await store.getState().setPropertyValue(bookId, 'due', todayIso()); // dated to today → in the current grid
  await store.getState().loadObjects();
  return { store, repos, bookId };
}

describe('CalendarView', () => {
  beforeEach(() => localStorage.clear());

  it('shows a dated object on its day and opens it on click', async () => {
    captured = null;
    const { store, bookId } = await setup();
    render(<NavProvider><NavProbe /><WorkspaceProvider store={store}><CalendarView /></WorkspaceProvider></NavProvider>);
    const item = await screen.findByRole('button', { name: 'Dune' });
    fireEvent.click(item);
    await waitFor(() => expect(captured).toEqual({ kind: 'object', objectId: bookId }));
  });

  it('a Daily note is a chip that opens its day, and cannot be dragged', async () => {
    captured = null;
    const { store } = await setup();
    await store.getState().saveDaily(todayIso(), { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hi' }] }] });
    await store.getState().loadObjects();
    render(<NavProvider><NavProbe /><WorkspaceProvider store={store}><CalendarView /></WorkspaceProvider></NavProvider>);
    const note = await screen.findByRole('button', { name: 'Daily note' });
    expect(note).not.toHaveAttribute('draggable');
    fireEvent.click(note);
    expect(captured).toEqual({ kind: 'day', date: todayIso() });
  });

  it('clicking a day opens the Day view for that day', async () => {
    captured = null;
    const { store } = await setup();
    render(<NavProvider><NavProbe /><WorkspaceProvider store={store}><CalendarView /></WorkspaceProvider></NavProvider>);
    fireEvent.click(screen.getByLabelText(`Open ${todayIso()}`));
    await waitFor(() => {
      expect(captured?.kind).toBe('day');
      if (captured?.kind === 'day') expect(captured.date).toBe(todayIso());
    });
  });

  it('navigates to the next month', async () => {
    const { store } = await setup();
    render(<NavProvider><NavProbe /><WorkspaceProvider store={store}><CalendarView /></WorkspaceProvider></NavProvider>);
    const before = document.querySelector('.app-crumb-cur')?.textContent;
    fireEvent.click(screen.getByLabelText('Next month'));
    expect(document.querySelector('.app-crumb-cur')?.textContent).not.toBe(before);
  });
});

const MODE_KEY = 'annoto-calendar-view';
const dt = { setData: () => {}, effectAllowed: '', dropEffect: '' };
const dueOf = (store: Awaited<ReturnType<typeof setup>>['store'], id: string) =>
  store.getState().objects.find((o) => o.id === id)?.properties?.due;
const tomorrow = () => addDays(todayIso(), 1);
const column = (iso: string) => document.querySelector(`[data-day="${iso}"]`) as HTMLElement;

async function renderView() {
  const ctx = await setup();
  render(<NavProvider><NavProbe /><WorkspaceProvider store={ctx.store}><CalendarView /><Toaster /></WorkspaceProvider></NavProvider>);
  await screen.findByRole('button', { name: 'Dune' });
  return ctx;
}

describe('CalendarView views', () => {
  beforeEach(() => localStorage.clear());

  it('switches to a week of 7 day columns and back to the month', async () => {
    await renderView();
    fireEvent.click(screen.getByRole('tab', { name: 'Week' }));
    expect(document.querySelectorAll('.app-cal-col')).toHaveLength(7);
    expect(screen.getByRole('button', { name: 'Dune' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Month' }));
    expect(document.querySelectorAll('.app-cell').length).toBeGreaterThanOrEqual(28);
  });

  it('a week offers its review; the month does not', async () => {
    captured = null;
    await renderView();
    expect(screen.queryByRole('button', { name: 'Review week' })).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Week' }));
    fireEvent.click(screen.getByRole('button', { name: 'Review week' }));
    expect(captured).toEqual({ kind: 'week', start: weekOf(todayIso(), 1) });
  });

  it('weeks start on the day chosen in Settings, with the day names in step', async () => {
    await renderView();
    const names = () => [...document.querySelectorAll('.app-dow')].map((el) => el.textContent);
    expect(names()).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    act(() => setFirstWeekday(0));
    expect(names()).toEqual(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
    fireEvent.keyDown(window, { key: 'w' });
    const days = [...document.querySelectorAll<HTMLElement>('.app-cal-col')].map((el) => el.dataset.day!);
    expect(days[0]).toBe(firstOfWeek(todayIso(), 0));
    expect(days).toContain(todayIso());
  });

  it('M, W and 3 switch the view; typing in a field does not', async () => {
    await renderView();
    fireEvent.keyDown(window, { key: '3' });
    expect(document.querySelectorAll('.app-cal-col')).toHaveLength(3);
    fireEvent.keyDown(window, { key: 'w' });
    expect(document.querySelectorAll('.app-cal-col')).toHaveLength(7);
    const input = document.createElement('input');
    document.body.appendChild(input);
    fireEvent.keyDown(input, { key: 'm' });
    expect(document.querySelectorAll('.app-cal-col')).toHaveLength(7);
    input.remove();
    fireEvent.keyDown(window, { key: 'm' });
    expect(document.querySelectorAll('.app-cell').length).toBeGreaterThanOrEqual(28);
  });

  it('remembers the last view', async () => {
    const { store } = await setup();
    const { unmount } = render(<NavProvider><WorkspaceProvider store={store}><CalendarView /></WorkspaceProvider></NavProvider>);
    fireEvent.click(screen.getByRole('tab', { name: '3 days' }));
    unmount();
    render(<NavProvider><WorkspaceProvider store={store}><CalendarView /></WorkspaceProvider></NavProvider>);
    expect(screen.getByRole('tab', { name: '3 days' })).toHaveAttribute('aria-selected', 'true');
    expect(localStorage.getItem(MODE_KEY)).toBe('3day');
  });

  it('arrows move by the view period and T comes back to today', async () => {
    await renderView();
    fireEvent.keyDown(window, { key: '3' });
    expect(column(todayIso())).not.toBeNull();
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(column(addDays(todayIso(), 3))).not.toBeNull();
    expect(column(todayIso())).toBeNull();
    fireEvent.keyDown(window, { key: 't' });
    expect(column(todayIso())).not.toBeNull();
  });
});

describe('CalendarView rescheduling', () => {
  beforeEach(() => {
    localStorage.setItem(MODE_KEY, '3day');
    useToasts.setState({ toasts: [] });
  });

  it('dropping an item on another day moves its date, and Undo puts it back', async () => {
    const { store, bookId } = await renderView();
    fireEvent.dragStart(screen.getByRole('button', { name: 'Dune' }), { dataTransfer: dt });
    fireEvent.dragOver(column(tomorrow()), { dataTransfer: dt });
    expect(column(tomorrow())).toHaveClass('drag-over');
    fireEvent.drop(column(tomorrow()), { dataTransfer: dt });
    // optimistic: on the new day before the write lands
    expect(within(column(tomorrow())).getByRole('button', { name: 'Dune' })).toBeInTheDocument();
    await waitFor(() => expect(dueOf(store, bookId)).toBe(tomorrow()));
    expect(screen.getByLabelText('Notifications')).toHaveTextContent(/Moved to/);
    fireEvent.click(screen.getByRole('button', { name: /Undo/ }));
    await waitFor(() => expect(dueOf(store, bookId)).toBe(todayIso()));
  });

  it('⌘Z undoes the last move while its toast shows', async () => {
    const { store, bookId } = await renderView();
    fireEvent.dragStart(screen.getByRole('button', { name: 'Dune' }), { dataTransfer: dt });
    fireEvent.drop(column(tomorrow()), { dataTransfer: dt });
    await waitFor(() => expect(dueOf(store, bookId)).toBe(tomorrow()));
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    await waitFor(() => expect(dueOf(store, bookId)).toBe(todayIso()));
    expect(screen.getByLabelText('Notifications')).toBeEmptyDOMElement();
  });

  it('a failed write puts the item back and says so', async () => {
    const { store, bookId } = await renderView();
    store.setState({ setPropertyValue: async () => { store.setState({ error: 'disk full' }); } });
    fireEvent.dragStart(screen.getByRole('button', { name: 'Dune' }), { dataTransfer: dt });
    fireEvent.drop(column(tomorrow()), { dataTransfer: dt });
    expect(await screen.findByRole('alert')).toHaveTextContent(/Couldn.t move it/);
    expect(within(column(todayIso())).getByRole('button', { name: 'Dune' })).toBeInTheDocument();
    expect(dueOf(store, bookId)).toBe(todayIso());
  });

  it('Alt+Right moves the focused item a day later', async () => {
    const { store, bookId } = await renderView();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Dune' }), { key: 'ArrowRight', altKey: true });
    await waitFor(() => expect(dueOf(store, bookId)).toBe(tomorrow()));
    // focus follows the item to its new day
    expect(within(column(tomorrow())).getByRole('button', { name: 'Dune' })).toHaveFocus();
    // the arrow did not also move the view
    expect(column(todayIso())).not.toBeNull();
  });
});

/** A calendar holding `occurrences`, and the workspace's to-dos `blocks` in a note called Plan. */
async function renderFull(occurrences: Occurrence[], blocks: unknown[] = []) {
  captured = null;
  const { store, repos, bookId } = await setup();
  const plan = await store.getState().createObjectTitled('Plan');
  if (blocks.length) await store.getState().saveDoc(plan, { type: 'doc', content: toNodes(blocks, { today: todayIso(), findNote: () => null }).nodes });
  await store.getState().loadTasks();
  await repos.calendar.replace('work', occurrences, new Date().toISOString());
  const client: CalendarClient = {
    list: async () => [{ id: 'work', name: 'Work', color: 'green', host: 'calendar.example.com', address: null }],
    probe: async () => '', add: async () => { throw new Error('no'); }, update: async () => { throw new Error('no'); }, remove: async () => {}, fetch: async () => '',
  };
  const calendar = createCalendarStore(repos.calendar, client, { now: () => new Date() });
  await calendar.getState().load();
  render(
    <NavProvider><NavProbe /><WorkspaceProvider store={store}><CalendarProvider store={calendar}><CalendarView /><Toaster /></CalendarProvider></WorkspaceProvider></NavProvider>,
  );
  await screen.findByRole('button', { name: 'Dune' });
  return { store, plan, bookId };
}
const today = (h: number, m = 0) => { const d = new Date(); d.setHours(h, m, 0, 0); return d.toISOString(); };
const occ = (key: string, h: number, extra: Partial<Occurrence> = {}): Occurrence => ({
  key, calendarId: 'work', start: today(h), end: today(h, 30), allDay: false, title: key, location: null, description: null, attendees: [], videoUrl: null, ...extra,
});
const lines = () => [...column(todayIso()).querySelectorAll('.app-cell__events > *')].map((el) => el.textContent);
const due = (text: string) => ({ text, due: todayIso() });

describe('CalendarView events, meetings and to-dos', () => {
  // A Wednesday in the middle of a month: the days around it are drawn in every view.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 16, 12));
    localStorage.clear();
    useToasts.setState({ toasts: [] });
  });
  afterEach(() => vi.useRealTimers());

  it.each(['Month', 'Week', '3 days'])('%s: events in time order, then objects, then due to-dos', async (view) => {
    await renderFull([occ('Review', 17), occ('Standup', 9)], [{ type: 'tasks', items: [due('Send the report')] }]);
    fireEvent.click(screen.getByRole('tab', { name: view }));
    await waitFor(() => expect(lines()).toEqual(['09:00 Standup', '17:00 Review', 'Dune', 'Send the report']));
    expect((screen.getByRole('button', { name: '09:00 Standup' }) as HTMLElement).style.getPropertyValue('--_s')).toBe('var(--type-green-solid)');
  });

  it('the month tells how many to-dos a day has, in one line that opens the day; one alone is its words', async () => {
    const { store, plan } = await renderFull([], [{ type: 'tasks', items: [due('Send the report'), due('Order seeds')] }]);
    await waitFor(() => expect(lines()).toEqual(['Dune', '2 to-dos']));
    expect(screen.queryByRole('checkbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^2 to-dos on/ }));
    expect(captured).toEqual({ kind: 'day', date: todayIso() });
    const seeds = store.getState().tasks.find((t) => t.text === 'Order seeds')!;
    await act(() => store.getState().setTaskState(seeds.taskId, 'done'));
    await waitFor(() => expect(lines()).toEqual(['Dune', 'Send the report']));
    fireEvent.click(screen.getByRole('button', { name: 'Send the report' }));
    expect(captured).toEqual({ kind: 'object', objectId: plan });
  });

  it('an event with no people and no call opens its day, and makes no note', async () => {
    const { store } = await renderFull([occ('Lunch', 13)]);
    const before = store.getState().objects.length;
    const lunch = await screen.findByRole('button', { name: '13:00 Lunch' });
    expect(lunch).toHaveAccessibleDescription('13:00–13:30 · Open the day');
    fireEvent.click(lunch);
    expect(captured).toEqual({ kind: 'day', date: todayIso() });
    expect(store.getState().objects).toHaveLength(before);
  });

  it("a click on a meeting makes its note, dated that day; the next one opens it again", async () => {
    const { store } = await renderFull([occ('Standup', 9, { videoUrl: 'https://meet.example.com/standup' })]);
    const meeting = await screen.findByRole('button', { name: '09:00 Standup' });
    expect(meeting).toHaveAccessibleDescription('09:00–09:30 · Make its note');
    fireEvent.click(meeting);
    await waitFor(() => expect(captured?.kind).toBe('object'));
    const first = captured;
    const note = store.getState().objects.find((o) => o.title === 'Standup');
    expect(captured).toEqual({ kind: 'object', objectId: note?.id });
    expect(Object.values(note?.properties ?? {})).toContain(todayIso());
    // Listed with its meeting only, which now opens it.
    expect(screen.getAllByText('Standup')).toHaveLength(1);
    expect(screen.getByRole('button', { name: '09:00 Standup' })).toHaveAccessibleDescription('09:00–09:30 · Open its note');
    captured = null;
    fireEvent.click(screen.getByRole('button', { name: '09:00 Standup' }));
    await waitFor(() => expect(captured).toEqual(first));
    expect(store.getState().objects.filter((o) => o.title === 'Standup')).toHaveLength(1);
  });

  it('an all-day event is text: it has no note to open', async () => {
    await renderFull([occ('Fair', 0, { allDay: true, start: todayIso(), end: tomorrow() })]);
    expect(await screen.findByText('Fair')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Fair' })).toBeNull();
  });

  it('a to-do goes to doing, then done in place, and Undo opens it again; its words open its note', async () => {
    const { store, plan } = await renderFull([], [{ type: 'tasks', items: [due('Send the report'), due('Order seeds')] }]);
    fireEvent.click(screen.getByRole('tab', { name: 'Week' }));
    const state = () => store.getState().tasks.find((t) => t.text === 'Send the report')?.state;
    const box = () => screen.getByRole('checkbox', { name: 'Send the report' });
    fireEvent.click(box());
    await waitFor(() => expect(state()).toBe('doing'));
    fireEvent.click(box());
    await waitFor(() => expect(state()).toBe('done'));
    expect(lines()).toEqual(['Dune', 'Send the report', 'Order seeds']);
    expect(box()).toBeChecked();
    // From the box, where a click leaves the focus: the page's keys still work there.
    fireEvent.keyDown(box(), { key: 'z', ctrlKey: true });
    await waitFor(() => expect(state()).toBe('doing'));
    fireEvent.click(screen.getByRole('button', { name: 'Send the report' }));
    expect(captured).toEqual({ kind: 'object', objectId: plan });
  });

  it('a crowded day of the month says how many more, and opens the day; the week shows them all', async () => {
    await renderFull([occ('Standup', 9), occ('Review', 17), occ('Retro', 18)], [{ type: 'tasks', items: [due('One'), due('Two')] }]);
    await waitFor(() => expect(lines()).toEqual(['09:00 Standup', '17:00 Review', '18:00 Retro', '+3 more']));
    fireEvent.click(screen.getByRole('button', { name: /^\+3 more on/ }));
    expect(captured).toEqual({ kind: 'day', date: todayIso() });
    fireEvent.keyDown(window, { key: 'w' });
    expect(lines()).toHaveLength(6);
  });

  it('an object moved by key to a crowded day leaves the focus on its "more"', async () => {
    const at = (h: number) => { const d = new Date(today(h)); d.setDate(d.getDate() + 1); return d.toISOString(); };
    const crowd = [8, 9, 10, 11].map((h) => occ(`M${h}`, h, { start: at(h), end: at(h + 1) }));
    const { store, bookId } = await renderFull(crowd);
    await waitFor(() => expect(within(column(tomorrow())).getByText('M8')).toBeInTheDocument());
    fireEvent.keyDown(screen.getByRole('button', { name: 'Dune' }), { key: 'ArrowRight', altKey: true });
    await waitFor(() => expect(dueOf(store, bookId)).toBe(tomorrow()));
    expect(within(column(tomorrow())).getByRole('button', { name: /^\+2 more on/ })).toHaveFocus();
  });
});
