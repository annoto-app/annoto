import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { NavProvider, useNav } from '../../stores/NavContext';
import type { ViewTarget } from '../../lib/nav/target';

let captured: ViewTarget | null = null;
function NavProbe() { captured = useNav().currentTarget; return null; }
const summary = () => document.querySelector('.home-summary')?.textContent;
import { todoBlock } from '../../lib/feed/todo';
import { createFeedStore } from '../../stores/useFeedStore';
import { FeedProvider } from '../../stores/FeedContext';
import { addDays, todayIso } from '../../lib/date/day';
import { createCalendarStore, type CalendarStore } from '../../stores/useCalendarStore';
import { CalendarProvider } from '../../stores/CalendarContext';
import type { CalendarClient } from '../../lib/calendar/client';
import type { Repos } from '../../lib/db/index';
import { HomeView } from './HomeView';
import { Toaster } from '../toast/Toaster';
import { useToasts } from '../toast/toastStore';

const opened = vi.hoisted(() => [] as string[]);
vi.mock('../../lib/openExternal', () => ({ openExternal: (url: string) => { opened.push(url); } }));


/** A calendar store with one Work calendar whose cache already holds `meetings` (local times today). */
async function calendarWith(repos: Repos, meetings: { title: string; from: [number, number]; to: [number, number]; with?: string[]; url?: string }[]): Promise<CalendarStore> {
  const client: CalendarClient = {
    list: async () => [{ id: 'work', name: 'Work', color: 'blue', host: 'calendar.google.com', address: null }],
    probe: async () => '', add: async () => { throw new Error('no'); }, update: async () => { throw new Error('no'); }, remove: async () => {}, fetch: async () => '',
  };
  const at = ([h, m]: [number, number]) => { const d = new Date(); d.setHours(h, m, 0, 0); return d.toISOString(); };
  await repos.calendar.replace('work', meetings.map((x) => ({
    key: x.title, calendarId: 'work', start: at(x.from), end: at(x.to), allDay: false, title: x.title, location: null, description: null, attendees: (x.with ?? []).map((name) => ({ name, email: null })), videoUrl: x.url ?? null,
  })), new Date().toISOString());
  const store = createCalendarStore(repos.calendar, client, { now: () => new Date() });
  await store.getState().load();
  return store;
}

async function setup(withAsk: boolean, meetings?: Parameters<typeof calendarWith>[1]) {
  localStorage.clear();
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const s = createWorkspaceStore(repos, pageTypeId);
  await s.getState().loadObjectTypes();
  const projectTypeId = await s.getState().createType({ name: 'Project' });
  const project = await s.getState().createObjectTitled('Apartment move', projectTypeId);
  await repos.objectDocs.save(project, { type: 'doc', content: [todoBlock({ text: 'Book the movers', url: null, date: addDays(todayIso(), -1) }, todayIso(), 'h1')] });
  await s.getState().loadObjects();
  await s.getState().loadTasks();
  const feed = createFeedStore(repos.feed, { captureBlock: s.getState().captureBlock, loadTasks: s.getState().loadTasks, today: todayIso, runRefresh: async () => {}, enableClaudeCode: async () => ({ refreshCommand: '', intervalMin: 60 }) });
  if (withAsk) await feed.getState().setItems('slack', [{ kind: 'ask', external_id: 'a', who: 'Sam', ask: 'Give me GitHub access', url: 'https://chat.example.com/t/1' }], 'Claude Code');
  useToasts.setState({ toasts: [] });
  opened.length = 0;
  const home = <NavProvider><NavProbe /><WorkspaceProvider store={s}><FeedProvider store={feed}><HomeView /><Toaster /></FeedProvider></WorkspaceProvider></NavProvider>;
  render(meetings ? <CalendarProvider store={await calendarWith(repos, meetings)}>{home}</CalendarProvider> : home);
  return { s, feed, repos };
}

const key = (k: string, extra: KeyboardEventInit = {}) => fireEvent.keyDown(document.activeElement ?? document.body, { key: k, ...extra });
const focused = () => (document.activeElement as HTMLElement | null)?.textContent ?? '';

describe('HomeView', () => {
  it('renders the briefing in order: date, summary, Today, Waiting on you, Projects in motion', async () => {
    await setup(true);
    await waitFor(() => expect(summary()).toBe('1 task (1 overdue) and 1 person waiting on you. · Apartment move 1 overdue'));
    const headings = screen.getAllByRole('heading').map((h) => h.textContent);
    expect(headings[0]).toMatch(/^\w+ \w{3} \d{1,2}$/);
    expect(headings.slice(1).map((h) => h?.replace(/\d+$/, ''))).toEqual(['Today', 'Waiting on you', 'Projects in motion']);
    expect(screen.getByRole('button', { name: 'Book the movers, in Apartment move' })).toBeInTheDocument();
  });

  it('the summary counts tasks, overdue and people', async () => {
    await setup(true);
    await waitFor(() => expect(summary()).toBe('1 task (1 overdue) and 1 person waiting on you. · Apartment move 1 overdue'));
  });

  it("each part of the summary leads to where it is listed: to-dos to the first of Today, the late project to itself, people to the first waiting row", async () => {
    await setup(true);
    fireEvent.click(await screen.findByRole('button', { name: '1 task (1 overdue)' }));
    expect(focused()).toMatch(/^Book the movers/);
    fireEvent.click(screen.getByRole('button', { name: 'Apartment move 1 overdue' }));
    expect(captured).toMatchObject({ kind: 'object' });
    fireEvent.click(screen.getByRole('button', { name: '1 person waiting on you' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Sam/ }));
  });

  it('a quiet day says so in plain text, with nothing to click', async () => {
    const { s } = await setup(false);
    const task = s.getState().tasks[0];
    await act(() => s.getState().setTaskState(task.taskId, 'done'));
    await waitFor(() => expect(summary()).toBe('Nothing scheduled and nobody waiting.'));
    expect(document.querySelector('.home-summary button')).toBeNull();
  });

  describe('the meeting', () => {
    const MEETINGS = [
      { title: 'Daily standup', from: [9, 30], to: [9, 45] },
      { title: 'Orion Pro sync', from: [11, 0], to: [12, 0], with: ['Sam', 'Noor Haddad'], url: 'https://meet.example.com/orion' },
      { title: 'Retro', from: [16, 0], to: [17, 0] },
    ] satisfies Parameters<typeof calendarWith>[1];
    const at = async (h: number, m: number, run: () => Promise<void>) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(2026, 9, 19, h, m));
      try { await run(); } finally { vi.useRealTimers(); }
    };
    const card = (name: string) => screen.findByRole('region', { name });

    it('shows the next one with what is open with its people, the rest in one line; the summary counts what is left', () => at(10, 40, async () => {
      await setup(true, MEETINGS);
      const next = await card('Next meeting');
      expect(next).toHaveTextContent('11:00 in 20 min');
      expect(next).toHaveTextContent('Sam, Noor Haddad · Sam is waiting on you');
      expect(within(next).getByRole('button', { name: /^Then 16:00 Retro/ })).toBeInTheDocument();
      expect(screen.queryByText(/Daily standup/)).toBeNull();
      expect(summary()).toMatch(/^2 meetings left \(next at 11:00\), 1 task/);
      fireEvent.click(screen.getByRole('button', { name: '2 meetings left (next at 11:00)' }));
      expect(captured).toEqual({ kind: 'day', date: todayIso() });
    }));

    it('from the keyboard: J reaches it first, ↵ opens its prep', () => at(10, 40, async () => {
      await setup(true, MEETINGS);
      const next = await card('Next meeting');
      key('j');
      expect(focused()).toBe('Orion Pro sync');
      expect(within(next).queryByText('Give me GitHub access')).toBeNull();
      fireEvent.click(document.activeElement!);
      expect(await within(next).findByText('Give me GitHub access')).toBeInTheDocument();
      expect(within(next).getByRole('button', { name: 'Hide prep' })).toBeInTheDocument();
    }));

    it('while it runs, says until when; Join opens the call', () => at(11, 10, async () => {
      await setup(true, MEETINGS);
      const now = await card('Meeting now');
      expect(now).toHaveTextContent('Now until 12:00');
      fireEvent.click(within(now).getByRole('button', { name: 'Join' }));
      expect(opened).toEqual(['https://meet.example.com/orion']);
    }));

    it("Notes makes the meeting's note and opens it", () => at(11, 10, async () => {
      const { s } = await setup(false, MEETINGS);
      fireEvent.click(within(await card('Meeting now')).getByRole('button', { name: 'Notes' }));
      await waitFor(() => expect(captured?.kind).toBe('object'));
      expect(s.getState().objects.find((o) => captured?.kind === 'object' && o.id === captured.objectId)?.title).toBe('Orion Pro sync');
    }));

    it('goes once the last one is over', () => at(18, 0, async () => {
      const { s } = await setup(false, MEETINGS);
      await act(() => s.getState().setTaskState(s.getState().tasks[0].taskId, 'done'));
      await waitFor(() => expect(summary()).toBe('Nothing left for today and nobody waiting.'));
      expect(screen.queryByRole('region', { name: /meeting/i })).toBeNull();
    }));
  });

  it('shows Annoto projects with no AI configured', async () => {
    await setup(false);
    await waitFor(() => expect(screen.getByRole('button', { name: /apartment move next.*overdue/i })).toBeInTheDocument());
    expect(screen.getByText(/connect an ai to see who is waiting on you/i)).toBeInTheDocument();
  });

  describe('Today', () => {
    const row = () => screen.queryByRole('button', { name: /^Book the movers/ });
    const dueOf = (s: Awaited<ReturnType<typeof setup>>['s']) => s.getState().tasks.find((t) => t.text === 'Book the movers')?.date;

    it('the box goes to doing, then done; the done row leaves and Undo brings it back as it was', async () => {
      const { s } = await setup(false);
      const box = () => screen.getByRole('checkbox', { name: 'Book the movers' });
      fireEvent.click(box());
      await waitFor(() => expect(s.getState().tasks[0].state).toBe('doing'));
      fireEvent.click(box());
      await waitFor(() => expect(row()).toBeNull());
      expect(screen.getByText('No to-dos for today')).toBeInTheDocument();
      fireEvent.click(within(screen.getByLabelText('Notifications')).getByRole('button', { name: 'Undo' }));
      await waitFor(() => expect(row()).toBeInTheDocument());
      expect(s.getState().tasks[0].state).toBe('doing');
    });

    it('E is done, S moves it to tomorrow, T makes a late one due today; ⌘Z undoes each', async () => {
      const { s } = await setup(false);
      key('j');
      key('e');
      await waitFor(() => expect(row()).toBeNull());
      await waitFor(() => expect(focused()).toMatch(/^Apartment move/));
      key('z', { ctrlKey: true });
      await waitFor(() => expect(row()).toBeInTheDocument());

      row()!.focus();
      key('s');
      await waitFor(() => expect(row()).toBeNull());
      expect(dueOf(s)).toBe(addDays(todayIso(), 1));
      expect(screen.getByLabelText('Notifications')).toHaveTextContent('Book the movers · moved to tomorrow');
      key('z', { ctrlKey: true });
      await waitFor(() => expect(dueOf(s)).toBe(addDays(todayIso(), -1)));

      await waitFor(() => expect(row()).toBeInTheDocument());
      row()!.focus();
      key('t');
      await waitFor(() => expect(dueOf(s)).toBe(todayIso()));
      expect(row()).toBeInTheDocument();
    });

    it('a double click on Move to tomorrow still undoes to the day it had', async () => {
      const { s } = await setup(false);
      await screen.findByRole('button', { name: /^Book the movers/ });
      const move = screen.getByRole('button', { name: 'Move to tomorrow' });
      fireEvent.click(move);
      fireEvent.click(move);
      await waitFor(() => expect(row()).toBeNull());
      await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
      key('z', { ctrlKey: true });
      await waitFor(() => expect(dueOf(s)).toBe(addDays(todayIso(), -1)));
    });

    it('the menu closes on a choice, and Pick a date… keeps it open', async () => {
      const { s } = await setup(false);
      await screen.findByRole('button', { name: /^Book the movers/ });
      const menu = () => screen.queryByRole('group', { name: 'Plan: Book the movers' });
      fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
      fireEvent.click(within(menu()!).getByRole('button', { name: 'Pick a date…' }));
      expect(menu()).toBeInTheDocument();
      expect(menu()!.closest('.an-collapse')).toBeNull(); // which would clip the last row's menu
      fireEvent.click(within(menu()!).getByRole('button', { name: /^Today/ }));
      expect(menu()).toBeNull();
      await waitFor(() => expect(dueOf(s)).toBe(todayIso()));
    });

    it('acting with the row’s own button moves focus to the next row, not off the page', async () => {
      await setup(true);
      await screen.findByRole('button', { name: /^Book the movers/ });
      const move = screen.getByRole('button', { name: 'Move to tomorrow' });
      move.focus();
      fireEvent.click(move);
      await waitFor(() => expect(focused()).toMatch(/^Sam/));
      const done = screen.getByRole('button', { name: 'Done' });
      done.focus();
      fireEvent.click(done);
      await waitFor(() => expect(focused()).toMatch(/^Apartment move/));
    });

    it('Undo gives a Task object back the status it had, whatever it was', async () => {
      const { s } = await setup(false);
      const st = () => s.getState();
      const type = await st().createType({ name: 'Ticket' });
      await st().updateType(type, { properties: [{ id: 'status', name: 'Status', kind: 'label', choices: ['Todo', 'Doing', 'Blocked', 'Done'] }, { id: 'due', name: 'Due', kind: 'date' }] });
      const ticket = await st().createObjectTitled('Fix the door', type);
      await st().setPropertyValue(ticket, 'status', 'Blocked');
      await st().setPropertyValue(ticket, 'due', todayIso());
      await act(() => st().loadTasks());
      const status = () => st().objects.find((o) => o.id === ticket)?.properties?.status;
      (await screen.findByRole('button', { name: 'Fix the door' })).focus();
      key('e');
      await waitFor(() => expect(status()).toBe('Done'));
      await waitFor(() => expect(screen.queryByRole('button', { name: 'Fix the door' })).toBeNull());
      key('z', { ctrlKey: true });
      await waitFor(() => expect(status()).toBe('Blocked'));
      expect(await screen.findByRole('button', { name: 'Fix the door' })).toBeInTheDocument();
    });

    it('R, a click and the menu open the note it is in', async () => {
      const { s } = await setup(false);
      const project = s.getState().tasks[0].objectId;
      key('j');
      key('r');
      expect(captured).toEqual({ kind: 'object', objectId: project });
    });

    it('A types a new to-do: ↵ writes it in today’s note, with the day after its !', async () => {
      const { s } = await setup(false);
      key('a');
      const field = screen.getByRole('textbox', { name: 'Add a to-do' });
      expect(document.activeElement).toBe(field);
      fireEvent.change(field, { target: { value: 'Buy milk' } });
      fireEvent.submit(field);
      expect(await screen.findByRole('button', { name: 'Buy milk' })).toBeInTheDocument();
      expect(field).toHaveValue('');
      fireEvent.change(field, { target: { value: 'Call Maya !tomorrow 9am' } });
      fireEvent.submit(field);
      await waitFor(() => expect(s.getState().tasks).toContainEqual(expect.objectContaining({ text: 'Call Maya', date: addDays(todayIso(), 1), time: '09:00' })));
      expect(screen.queryByRole('button', { name: 'Call Maya' })).toBeNull();
      await waitFor(() => expect(screen.getByLabelText('Notifications')).toHaveTextContent(/Call Maya · added for/));
      const st = s.getState();
      const daily = st.objects.find((o) => o.typeId === st.dailyNoteTypeId && o.title === todayIso())!;
      expect(st.tasks.filter((t) => t.objectId === daily.id).map((t) => t.text)).toEqual(['Buy milk', 'Call Maya']);
    });

    it('shows six rows, then the rest on a click; one just added always shows', async () => {
      const { s } = await setup(false);
      for (let i = 1; i <= 6; i++) await act(() => s.getState().captureBlock('today', `t${i}`, todoBlock({ text: `Task ${i}`, url: null, date: null }, todayIso())));
      await act(() => s.getState().loadTasks());
      const texts = () => [...document.querySelectorAll('.home-todo__text')].map((e) => e.textContent);
      expect(await screen.findByRole('button', { name: /^\+1/ })).toBeInTheDocument();
      const field = screen.getByRole('textbox', { name: 'Add a to-do' });
      fireEvent.change(field, { target: { value: 'Just now' } });
      fireEvent.submit(field);
      await waitFor(() => expect(texts()).toContain('Just now'));
      fireEvent.click(screen.getByRole('button', { name: /^\+/ }));
      expect(texts()).toHaveLength(8);
    });

    it('lists the tracker tasks the AI sent, which the sentence counts', async () => {
      const { feed } = await setup(false);
      await act(() => feed.getState().setItems('clickup', [{ kind: 'task', external_id: 'APP-7', key: 'APP-7', title: 'Review the checkout copy', url: 'https://tracker.example.com/APP-7', project_name: 'Orion Pro' }], 'Claude Code').then(() => {}));
      expect(summary()).toMatch(/^2 tasks \(1 overdue\)/);
      fireEvent.click(screen.getByRole('button', { name: /APP-7.*Review the checkout copy.*Orion Pro/ }));
      expect(opened).toContain('https://tracker.example.com/APP-7');
    });
  });

  it('a folded section opens when the sentence or A leads into it; its rows are out of J and K', async () => {
    await setup(true);
    const title = await screen.findByRole('button', { name: /^Today/ });
    fireEvent.click(title);
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Book the movers/ })).toBeNull());
    title.blur();
    key('j');
    expect(focused()).toMatch(/^Sam/);
    fireEvent.click(screen.getByRole('button', { name: '1 task (1 overdue)' }));
    await waitFor(() => expect(focused()).toMatch(/^Book the movers/));
    fireEvent.click(title);
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Add a to-do' })).toBeNull());
    title.blur();
    key('a');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('textbox', { name: 'Add a to-do' })));
  });

  describe('the end of the day', () => {
    const evening = async (run: () => Promise<void>, hour = 18) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(2026, 9, 19, hour));
      try { await run(); } finally { vi.useRealTimers(); }
    };
    const add = async (s: Awaited<ReturnType<typeof setup>>['s'], text: string, date: string | null = null) => {
      await act(() => s.getState().captureBlock('today', text, todoBlock({ text, url: null, date }, todayIso())));
      await act(() => s.getState().loadTasks());
    };

    it('moves what was due today to tomorrow, late ones stay; Undo brings all of it back', () => evening(async () => {
      const { s } = await setup(false);
      await add(s, 'Water the plants');
      await add(s, 'Reply to Maya', todayIso());
      fireEvent.click(await screen.findByRole('button', { name: 'Move 2 to tomorrow' }));
      await waitFor(() => expect(screen.queryByRole('button', { name: 'Water the plants' })).toBeNull());
      expect(screen.getByRole('button', { name: /^Book the movers,/ })).toBeInTheDocument();
      expect(screen.getByLabelText('Notifications')).toHaveTextContent('2 to-dos · moved to tomorrow');
      fireEvent.click(screen.getByRole('button', { name: 'Tomorrow: 2 to-dos' }));
      expect(captured).toEqual({ kind: 'day', date: addDays(todayIso(), 1) });
      key('z', { ctrlKey: true });
      expect(await screen.findByRole('button', { name: 'Water the plants' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Reply to Maya' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^Tomorrow:/ })).toBeNull();
    }));

    it('offers neither during the day', () => evening(async () => {
      const { s } = await setup(false);
      await add(s, 'Water the plants');
      await add(s, 'Order seeds', addDays(todayIso(), 1));
      expect(await screen.findByRole('button', { name: 'Water the plants' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Move 1 to tomorrow' })).toBeNull();
      expect(screen.queryByRole('button', { name: /^Tomorrow:/ })).toBeNull();
    }, 11));

    it('counts what got done, and lists it to untick a to-do or bring an ask back', async () => {
      const { s, feed } = await setup(true);
      await add(s, 'Water the plants');
      await act(() => s.getState().setTaskState(s.getState().tasks.find((t) => t.text === 'Water the plants')!.taskId, 'done'));
      await act(() => feed.getState().dismiss(feed.getState().items[0].id));
      fireEvent.click(await screen.findByRole('button', { name: '2 done' }));
      const list = await screen.findByRole('list', { name: 'Done today' });
      expect(list).toHaveTextContent('Sam: Give me GitHub access');
      fireEvent.click(within(list).getByRole('button', { name: 'Bring back' }));
      expect(await screen.findByRole('button', { name: /^Sam/ })).toBeInTheDocument();
      fireEvent.click(within(list).getByRole('checkbox', { name: 'Water the plants' }));
      await waitFor(() => expect(screen.queryByRole('button', { name: /done$/ })).toBeNull());
      expect(s.getState().tasks.find((t) => t.text === 'Water the plants')?.state).toBe('open');
    });
  });

  it('no longer shows Keep in mind, Jump back in or Active projects', async () => {
    await setup(false);
    await screen.findByRole('heading', { name: /projects in motion/i });
    expect(screen.queryByText(/keep in mind/i)).toBeNull();
    expect(screen.queryByText(/jump back in/i)).toBeNull();
    expect(screen.queryByText(/active projects/i)).toBeNull();
  });

  it('Connect AI opens Settings at AI', async () => {
    await setup(false);
    fireEvent.click(screen.getAllByRole('button', { name: /connect an ai/i })[0]);
    expect(captured).toEqual({ kind: 'settings', section: 'ai' });
  });

  it('moves to the new day after midnight while it stays open', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'], now: new Date(2026, 9, 19, 23, 59, 30) });
    try {
      await setup(false);
      expect(await screen.findByRole('heading', { level: 1, name: 'Monday Oct 19' })).toBeInTheDocument();
      act(() => vi.advanceTimersByTime(60_000));
      expect(screen.getByRole('heading', { level: 1, name: 'Tuesday Oct 20' })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  describe('keyboard', () => {
    it('J and K move between to-dos, people and projects; the arrows move once on a row', async () => {
      await setup(true);
      await screen.findByRole('button', { name: /^Sam/ });
      await screen.findByRole('button', { name: /apartment move next/i });
      key('ArrowDown');
      expect(document.activeElement).toBe(document.body);
      key('j');
      expect(focused()).toMatch(/^Book the movers/);
      key('j');
      expect(focused()).toMatch(/^Sam/);
      key('j');
      expect(focused()).toMatch(/^Apartment move/);
      key('j');
      expect(focused()).toMatch(/^Apartment move/);
      key('ArrowUp');
      expect(focused()).toMatch(/^Sam/);
      key('k');
      key('k');
      expect(focused()).toMatch(/^Book the movers/);
    });

    it('E marks the ask done and focus moves to the next row; ⌘Z brings it back', async () => {
      await setup(true);
      await screen.findByRole('button', { name: /^Sam/ });
      key('j'); // the to-do
      key('j');
      key('e');
      await waitFor(() => expect(screen.queryByRole('button', { name: /^Sam/ })).toBeNull());
      await waitFor(() => expect(focused()).toMatch(/^Apartment move/));
      expect(screen.getByLabelText('Notifications')).toHaveTextContent('Sam · done');
      key('z', { ctrlKey: true }); // ⌘ on a Mac; the test runs as another platform
      expect(await screen.findByRole('button', { name: /^Sam/ })).toBeInTheDocument();
    });

    it('S snoozes the ask until tomorrow, with no to-do; focus moves on; ⌘Z brings it back', async () => {
      const { s } = await setup(true);
      await screen.findByRole('button', { name: /^Sam/ });
      key('j'); // the to-do
      key('j');
      key('s');
      await waitFor(() => expect(screen.queryByRole('button', { name: /^Sam/ })).toBeNull());
      await waitFor(() => expect(focused()).toMatch(/^Apartment move/));
      expect(screen.getByLabelText('Notifications')).toHaveTextContent('Sam · snoozed until tomorrow');
      const st = s.getState();
      expect(st.objects.some((o) => o.typeId === st.dailyNoteTypeId && o.title === todayIso())).toBe(false);
      key('z', { ctrlKey: true });
      expect(await screen.findByRole('button', { name: /^Sam/ })).toBeInTheDocument();
    });

    it('the Snooze button snoozes the ask; Undo in the toast brings it back', async () => {
      await setup(true);
      await screen.findByRole('button', { name: /^Sam/ });
      fireEvent.click(screen.getByRole('button', { name: 'Snooze until tomorrow' }));
      await waitFor(() => expect(screen.queryByRole('button', { name: /^Sam/ })).toBeNull());
      fireEvent.click(within(screen.getByLabelText('Notifications')).getByRole('button', { name: 'Undo' }));
      expect(await screen.findByRole('button', { name: /^Sam/ })).toBeInTheDocument();
    });

    it('N marks the ask Not relevant: it goes, the mute is kept, ⌘Z takes both back', async () => {
      const { feed } = await setup(true);
      await screen.findByRole('button', { name: /^Sam/ });
      key('j'); // the to-do
      key('j');
      key('n');
      await waitFor(() => expect(screen.queryByRole('button', { name: /^Sam/ })).toBeNull());
      await waitFor(() => expect(focused()).toMatch(/^Apartment move/));
      expect(screen.getByLabelText('Notifications')).toHaveTextContent('Sam · not relevant');
      expect(feed.getState().mutes).toEqual([expect.objectContaining({ who: 'Sam', scope: 'similar', title: 'Give me GitHub access' })]);
      key('z', { ctrlKey: true });
      expect(await screen.findByRole('button', { name: /^Sam/ })).toBeInTheDocument();
      expect(feed.getState().mutes).toEqual([]);
    });

    it("T puts the ask in today's note; R opens the thread", async () => {
      const { s } = await setup(true);
      await screen.findByRole('button', { name: /^Sam/ });
      key('j'); // the to-do
      key('j');
      key('r');
      expect(opened).toEqual(['https://chat.example.com/t/1']);
      key('t');
      await waitFor(() => expect(screen.queryByRole('button', { name: /^Sam/ })).toBeNull());
      const st = s.getState();
      const daily = st.objects.find((o) => o.typeId === st.dailyNoteTypeId && o.title === todayIso())!;
      expect(JSON.stringify(await st.getDoc(daily.id))).toContain('Give me GitHub access');
    });

    it('R on a promise found in a note opens that note', async () => {
      const { s, feed } = await setup(false);
      const meeting = await s.getState().createObjectTitled('Budget call', s.getState().pageTypeId);
      await act(() => feed.getState().proposePromises({ id: meeting, title: 'Budget call', day: todayIso(), people: [] }, [{ direction: 'mine', who: 'Ines', what: 'Send the draft', due: null, quote: null }]));
      await screen.findByRole('button', { name: /^Ines/ });
      key('j'); // the to-do
      key('j');
      key('r');
      expect(captured).toEqual(expect.objectContaining({ kind: 'object', objectId: meeting }));
    });

    it('does nothing while typing in a field, or on a project', async () => {
      await setup(true);
      await screen.findByRole('button', { name: /^Sam/ });
      const field = document.createElement('input');
      document.body.appendChild(field);
      field.focus();
      key('j');
      expect(document.activeElement).toBe(field);
      field.remove();
      key('j');
      key('j');
      key('j');
      expect(focused()).toMatch(/^Apartment move/);
      key('e');
      expect(screen.getByRole('button', { name: /^Sam/ })).toBeInTheDocument();
    });
  });

  it('offers this week’s review on a Friday', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2026, 11, 4, 9)); // Friday
      await setup(false);
      fireEvent.click(await screen.findByRole('button', { name: 'Review this week' }));
      expect(captured).toEqual({ kind: 'week', start: '2026-11-30' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('offers last week’s review on a Monday, and none midweek', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2026, 11, 7, 9)); // Monday
      await setup(false);
      fireEvent.click(await screen.findByRole('button', { name: 'Review last week' }));
      expect(captured).toEqual({ kind: 'week', start: '2026-11-30' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows no review link midweek', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2026, 11, 2, 9)); // Wednesday
      await setup(false);
      await waitFor(() => expect(summary()).toBeTruthy());
      expect(screen.queryByRole('button', { name: /^Review/ })).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
