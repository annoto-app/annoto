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
  const feed = createFeedStore(repos.feed, { captureBlock: s.getState().captureBlock, loadTasks: s.getState().loadTasks, today: todayIso, runRefresh: async () => {} });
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
  it('shows, in order: the date, what is overdue, who is waiting, the projects in motion', async () => {
    await setup(true);
    await screen.findByRole('button', { name: /^Sam/ });
    const headings = screen.getAllByRole('heading').map((h) => h.textContent);
    expect(headings[0]).toMatch(/^\w+ \w{3} \d{1,2}$/);
    expect(headings.slice(1).map((h) => h?.replace(/\d+$/, ''))).toEqual(['Overdue', 'Waiting on you', 'Projects in motion']);
  });

  it('Overdue shows how late each to-do is; ticked, it goes and the section with it', async () => {
    await setup(false, []);
    const overdue = await screen.findByRole('region', { name: /^Overdue/ });
    expect(await within(overdue).findByText('1 day late')).toBeInTheDocument();
    // All of it is in sight: nowhere else to go.
    expect(within(overdue).queryByRole('button', { name: 'See all' })).toBeNull();
    fireEvent.click(within(overdue).getByRole('checkbox'));
    await waitFor(() => expect(within(overdue).getByRole('checkbox')).toBePartiallyChecked());
    fireEvent.click(within(overdue).getByRole('checkbox'));
    await waitFor(() => expect(screen.queryByRole('region', { name: /^Overdue/ })).toBeNull(), { timeout: 3000 });
  });

  it('Overdue "Not today" puts a to-do away until tomorrow; the count and See all stay, to Tasks', async () => {
    await setup(false, []);
    fireEvent.click(await screen.findByRole('button', { name: 'Not today' }));
    const overdue = screen.getByRole('region', { name: /^Overdue/ });
    await waitFor(() => expect(within(overdue).queryByRole('checkbox')).toBeNull());
    fireEvent.click(within(overdue).getByRole('button', { name: 'See all' }));
    expect(captured).toEqual({ kind: 'tasks' });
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

    it('shows the next one with what is open with its people, the rest in one line', () => at(10, 40, async () => {
      await setup(true, MEETINGS);
      const next = await card('Next meeting');
      expect(next).toHaveTextContent('11:00 in 20 min');
      expect(next).toHaveTextContent('Sam, Noor Haddad');
      expect(screen.queryByText(/Daily standup/)).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: /^Then 16:00 Retro/ }));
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

    it('calls an event with no one in it an event, and its title opens the day', () => at(12, 30, async () => {
      await setup(false, MEETINGS);
      const next = await card('Next event');
      expect(screen.queryByRole('region', { name: 'Next meeting' })).toBeNull();
      fireEvent.click(within(next).getByRole('button', { name: 'Retro' }));
      expect(captured).toEqual({ kind: 'day', date: todayIso() });
    }));

    it('goes once the last one is over', () => at(18, 0, async () => {
      await setup(false, MEETINGS);
      await screen.findByRole('button', { name: /apartment move next/i });
      expect(screen.queryByRole('region', { name: /meeting/i })).toBeNull();
    }));
  });

  it('shows Annoto projects with no AI configured', async () => {
    await setup(false);
    await waitFor(() => expect(screen.getByRole('button', { name: /apartment move next.*overdue/i })).toBeInTheDocument());
    expect(screen.getByText('See who is waiting on you')).toBeInTheDocument();
  });

  it('no longer shows Today, Keep in mind, Jump back in or Active projects', async () => {
    await setup(false);
    await screen.findByRole('heading', { name: /projects in motion/i });
    expect(screen.queryByRole('heading', { name: /^today/i })).toBeNull();
    expect(screen.queryByText(/keep in mind/i)).toBeNull();
    expect(screen.queryByText(/jump back in/i)).toBeNull();
    expect(screen.queryByText(/active projects/i)).toBeNull();
  });

  it('Add an account opens Settings at Home', async () => {
    await setup(false);
    fireEvent.click(screen.getByRole('button', { name: 'Add an account' }));
    expect(captured).toEqual({ kind: 'settings', section: 'home' });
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
    it('J and K move between people and projects; the arrows move once on a row', async () => {
      await setup(true);
      await screen.findByRole('button', { name: /^Sam/ });
      await screen.findByRole('button', { name: /apartment move next/i });
      key('ArrowDown');
      expect(document.activeElement).toBe(document.body);
      key('j');
      expect(focused()).toMatch(/^Sam/);
      key('j');
      expect(focused()).toMatch(/^Apartment move/);
      key('j');
      expect(focused()).toMatch(/^Apartment move/);
      key('ArrowUp');
      expect(focused()).toMatch(/^Sam/);
      key('k');
      expect(focused()).toMatch(/^Sam/);
    });

    it('E marks the ask done and focus moves to the next row; ⌘Z brings it back', async () => {
      await setup(true);
      await screen.findByRole('button', { name: /^Sam/ });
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
      await screen.findByRole('button', { name: /apartment move next/i });
      expect(screen.queryByRole('button', { name: /^Review/ })).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
