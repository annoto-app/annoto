import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, act, cleanup } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { createFeedStore, type FeedStore } from '../../stores/useFeedStore';
import { FeedProvider } from '../../stores/FeedContext';
import { extractTodos } from '../../lib/editor/doc';
import { addDays, todayIso } from '../../lib/date/day';
import { SyncControllerContext } from '../../stores/syncController';
import type { SyncController } from '../../lib/sync/lock';
import { WaitingSection } from './WaitingSection';
import { Toaster } from '../toast/Toaster';
import { useToasts } from '../toast/toastStore';

const hoursAgo = (h: number) => new Date(Date.now() - h * 3600e3).toISOString();
const ask = (id: string, who: string, extra: Record<string, unknown> = {}) => ({ kind: 'ask', external_id: id, who, ask: `Ask ${id}`, occurred_at: hoursAgo(1), ...extra });

async function setup(items?: unknown[]) {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const ws = createWorkspaceStore(repos, pageTypeId);
  await ws.getState().loadObjects();
  await ws.getState().loadObjectTypes();
  const runRefresh = vi.fn(async () => {});
  const enableClaudeCode = vi.fn(async () => ({ refreshCommand: 'claude -p "go"', intervalMin: 60 }));
  const feed = createFeedStore(repos.feed, { captureBlock: ws.getState().captureBlock, loadTasks: ws.getState().loadTasks, today: todayIso, runRefresh, enableClaudeCode });
  if (items) await feed.getState().setItems('slack', items, 'Claude Code');
  return { ws, feed, repos, runRefresh, enableClaudeCode };
}

function show(feed: FeedStore, openExternal = vi.fn(), onConnect = vi.fn(), openNote = vi.fn()) {
  useToasts.setState({ toasts: [] });
  render(<FeedProvider store={feed}><WaitingSection openExternal={openExternal} openNote={openNote} onConnect={onConnect} /><Toaster /></FeedProvider>);
  return { openExternal, onConnect, openNote };
}

const rowOf = (text: string) => screen.getByText(text).closest('li')!;

async function todaysTodos(ws: Awaited<ReturnType<typeof setup>>['ws']) {
  const st = ws.getState();
  const daily = st.objects.find((o) => o.typeId === st.dailyNoteTypeId && o.title === todayIso())!;
  return extractTodos(await st.getDoc(daily.id));
}

describe('WaitingSection', () => {
  afterEach(() => localStorage.clear());

  it('one row per person: who, where from at a glance, the ask and waiting time; a click opens the thread: how and when it was asked, the quote, the latest message', async () => {
    const { feed } = await setup();
    await feed.getState().setItems('gmail', [
      ask('m', 'Jordan Blake', { who_org: 'Northwind', ask: 'Fix the ticket #12 status', where: 'Email', related: ['APP-2510'], project_name: 'Harbor', excerpt: 'It still says waiting on customer.', occurred_at: hoursAgo(5), last_activity_at: hoursAgo(2) }),
    ], 'Claude Code');
    show(feed);
    const row = rowOf('Fix the ticket #12 status');
    const line = within(row).getByRole('button', { name: /jordan blake/i });
    expect(line).toHaveTextContent(/via Email/);
    expect(within(row).getByText('5h')).toBeInTheDocument();
    expect(within(row).queryByText(/Northwind/)).toBeNull();
    expect(screen.getByRole('heading', { name: /waiting on you/i })).toHaveTextContent('1');

    expect(line).toHaveClass('home-trunc');
    fireEvent.click(line);
    expect(line).toHaveAttribute('aria-expanded', 'true');
    // Open, the whole ask shows: the line wraps instead of cutting it.
    expect(line).not.toHaveClass('home-trunc');
    // The thread as a short timeline: how and when it was asked, with the quote; then the latest message.
    const [asked, latest] = within(row).getAllByRole('listitem').filter((li) => li.classList.contains('home-thread__step'));
    expect(within(asked).getByText(/^Email · Northwind · .+ · 5 hours ago · APP-2510$/)).toBeInTheDocument();
    expect(within(asked).getByText('“It still says waiting on customer.”')).toBeInTheDocument();
    expect(latest).toHaveTextContent('Latest message · 2 hours ago');
    expect(row.querySelector('dl')).toBeNull();
  });

  it('labels an ask with the project it is about', async () => {
    const { feed } = await setup([ask('r', 'Tom', { ask: 'Confirm the knob', project_name: 'Orion Pro' }), ask('n', 'Ada')]);
    show(feed);
    expect(within(rowOf('Confirm the knob')).getByText('Orion Pro')).toHaveClass('home-chip--project');
    expect(within(rowOf('Ask n')).queryByText('Orion Pro')).toBeNull();
  });

  it('marks waiting of a day or more, in words for screen readers', async () => {
    const { feed } = await setup([ask('s', 'Robin', { occurred_at: hoursAgo(50) })]);
    show(feed);
    const wait = within(rowOf('Ask s')).getByLabelText('waiting 2 days');
    expect(wait).toHaveClass('home-wait--long');
    expect(wait).toHaveTextContent('2d');
  });

  it('"+1" sits by the name, before the ask; a click on the line shows the other asks of the same person', async () => {
    const { feed } = await setup([ask('a', 'Sam', { urgency: 'now' }), ask('b', 'sam ', { urgency: 'later' })]);
    show(feed);
    expect(screen.queryByText('Ask b')).toBeNull();
    const line = screen.getByRole('button', { name: /sam.*and 1 more/i });
    expect(within(line).getByText('+1').compareDocumentPosition(within(line).getByText('Ask a')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(line);
    expect(screen.getByText('Ask b')).toBeInTheDocument();
  });

  it('caps at 6 people with "+N more"', async () => {
    const { feed } = await setup(Array.from({ length: 8 }, (_, i) => ask(`p${i}`, `Person ${i}`, { occurred_at: hoursAgo(10 - i) })));
    show(feed);
    expect(screen.getAllByText(/^Person \d$/)).toHaveLength(6);
    fireEvent.click(screen.getByRole('button', { name: '+2 more people' }));
    expect(screen.getAllByText(/^Person \d$/)).toHaveLength(8);
  });

  it('Reply opens the source app, and is absent without a link', async () => {
    const { feed } = await setup([ask('u', 'Marco', { url: 'https://slack.com/u' }), ask('n', 'Ada')]);
    const { openExternal } = show(feed);
    fireEvent.click(within(rowOf('Ask u')).getByRole('button', { name: 'Reply in Slack' }));
    expect(openExternal).toHaveBeenCalledWith('https://slack.com/u');
    expect(within(rowOf('Ask n')).queryByRole('button', { name: /reply/i })).toBeNull();
  });

  describe('promises from your notes', () => {
    const note = { id: 'm1', title: 'Budget call', day: '2026-12-03', people: ['Sara Lindqvist'] };
    const promise = (what: string, due: string | null = null) => ({ direction: 'mine' as const, who: 'Sara', what, due, quote: 'You will send Sara the draft.' });

    it('show on the person’s row with when they are due; the thread says the note, and R opens it', async () => {
      const { feed } = await setup([ask('s', 'Sara Lindqvist', { ask: 'Reply about the offsite', url: 'https://slack.com/s', urgency: 'later' })]);
      await feed.getState().proposePromises(note, [promise('Send the budget draft', todayIso())]);
      const { openNote } = show(feed);
      const line = screen.getByRole('button', { name: /sara lindqvist.*and 1 more/i });
      // Due today, the promise comes before the Slack ask for later of the same person.
      expect(line).toHaveTextContent('Send the budget draft');
      expect(line).toHaveTextContent(/via Your notes/);
      const row = line.closest('li')!;
      expect(within(row).getByText('Today')).toBeInTheDocument();
      fireEvent.click(line);
      expect(within(row).getAllByText(/^Your notes · Budget call · /)[0]).toBeInTheDocument();
      expect(within(row).getByText('“You will send Sara the draft.”')).toBeInTheDocument();
      fireEvent.click(within(row).getAllByRole('button', { name: 'Open the note' })[0]);
      expect(openNote).toHaveBeenCalledWith('m1');
    });

    it('show without an AI connected, before the card that offers one, and the sync line stays unset', async () => {
      const { feed } = await setup();
      await feed.getState().proposePromises(note, [promise('Send the budget draft')]);
      show(feed);
      const row = rowOf('Send the budget draft');
      const card = document.querySelector('[data-home-setup]')!;
      expect(card).not.toBeNull();
      expect(row.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(card).toHaveTextContent('Connect an AI to see who is waiting in chat and email');
      // The card is the one way to connect: no Refresh or second Connect AI by the heading.
      expect(screen.queryByText(/^Updated/)).toBeNull();
      expect(screen.queryByRole('button', { name: /^refresh$/i })).toBeNull();
      expect(screen.getAllByRole('button', { name: /connect an ai/i })).toHaveLength(1);
    });
  });

  it('⋯ opens the plan menu; Escape closes it and returns focus to ⋯', async () => {
    const { feed } = await setup([ask('m', 'Marco')]);
    show(feed);
    const more = within(rowOf('Ask m')).getByRole('button', { name: 'More actions' });
    fireEvent.click(more);
    expect(more).toHaveAttribute('aria-expanded', 'true');
    const menu = within(rowOf('Ask m')).getByRole('group', { name: /plan/i });
    fireEvent.keyDown(within(menu).getByRole('button', { name: /^today/i }), { key: 'Escape' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    expect(more).toHaveFocus();
  });

  it('⋯ › Today converts the ask into today\'s note and removes the row', async () => {
    const { ws, feed } = await setup([ask('d', 'Marco', { ask: 'Check the OEM build' })]);
    show(feed);
    const row = rowOf('Check the OEM build');
    fireEvent.click(within(row).getByRole('button', { name: 'More actions' }));
    fireEvent.click(within(row).getByRole('button', { name: /^today/i }));
    await waitFor(() => expect(screen.queryByText('Check the OEM build')).toBeNull());
    expect((await todaysTodos(ws)).some((t) => t.text === 'Check the OEM build')).toBe(true);
  });

  it('⋯ › Tomorrow writes a todo dated tomorrow; "Pick a date…" starts at the due date', async () => {
    const { ws, feed } = await setup([ask('t', 'Marco', { ask: 'Send Thursday slides' }), ask('due', 'Ada', { ask: 'Ship it', due: '2026-12-01' })]);
    show(feed);
    const due = rowOf('Ship it');
    fireEvent.click(within(due).getByRole('button', { name: 'More actions' }));
    fireEvent.click(within(due).getByRole('button', { name: /pick a date/i }));
    expect(within(due).getByLabelText('Pick a date')).toHaveValue('2026-12-01');
    const row = rowOf('Send Thursday slides');
    fireEvent.click(within(row).getByRole('button', { name: 'More actions' }));
    fireEvent.click(within(row).getByRole('button', { name: /^tomorrow/i }));
    await waitFor(() => expect(screen.queryByText('Send Thursday slides')).toBeNull());
    expect((await todaysTodos(ws)).find((t) => t.text.startsWith('Send Thursday slides'))?.date).toBe(addDays(todayIso(), 1));
  });

  it('⋯ › Mute hides everything from that person in that source; the toast says so', async () => {
    const { feed } = await setup([ask('a', 'Jordan Reyes', { ask: 'Join the lunch poll' }), ask('b', 'Jordan Reyes', { ask: 'Review the budget' }), ask('c', 'Noor', { ask: 'Sign it' })]);
    show(feed);
    const row = rowOf('Join the lunch poll');
    fireEvent.click(within(row).getByRole('button', { name: 'More actions' }));
    fireEvent.click(within(row).getByRole('button', { name: /^mute jordan in slack/i }));
    await waitFor(() => expect(screen.queryByText('Join the lunch poll')).toBeNull());
    expect(screen.queryByText('Review the budget')).toBeNull();
    expect(screen.getByText('Sign it')).toBeInTheDocument();
    expect(screen.getByLabelText('Notifications')).toHaveTextContent('Jordan Reyes in Slack · muted');
  });

  it('⋯ › Not relevant is offered on every person; muting the person is not, on a promise from the person’s notes', async () => {
    const { feed } = await setup();
    await feed.getState().proposePromises({ id: 'n1', title: 'Budget call', day: todayIso(), people: [] }, [{ direction: 'mine', who: 'Ines', what: 'Send the draft', due: null, quote: null }]);
    show(feed);
    const row = rowOf('Send the draft');
    fireEvent.click(within(row).getByRole('button', { name: 'More actions' }));
    expect(within(row).queryByRole('button', { name: /^mute/i })).toBeNull();
    fireEvent.click(within(row).getByRole('button', { name: /^not relevant/i }));
    await waitFor(() => expect(screen.queryByText('Send the draft')).toBeNull());
    expect(screen.getByLabelText('Notifications')).toHaveTextContent('Ines · not relevant');
  });

  it('Done removes the row and offers Undo, which brings it back; a failing action shows an alert instead', async () => {
    const { feed, repos } = await setup([ask('x', 'Marco', { ask: 'Read the RFC' })]);
    show(feed);
    fireEvent.click(within(rowOf('Read the RFC')).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByText('Read the RFC')).toBeNull());
    const toasts = screen.getByLabelText('Notifications');
    expect(toasts).toHaveTextContent('Marco · done');
    fireEvent.click(within(toasts).getByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Read the RFC')).toBeInTheDocument();
    expect(toasts).toBeEmptyDOMElement();

    const failing = createFeedStore({ ...repos.feed, close: async () => { throw new Error('disk full'); } }, { captureBlock: async () => {}, loadTasks: async () => {}, today: todayIso, runRefresh: async () => {}, enableClaudeCode: async () => ({ refreshCommand: '', intervalMin: 60 }) });
    await failing.getState().setItems('slack', [ask('y', 'Ada', { ask: 'Approve it' })], null);
    show(failing);
    fireEvent.click(within(rowOf('Approve it')).getByRole('button', { name: 'Done' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/disk full/);
  });

  it('Undo goes away by itself after 5 seconds', async () => {
    const { feed } = await setup([ask('x', 'Marco', { ask: 'Read the RFC' })]);
    show(feed);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await act(async () => { await feed.getState().dismiss(feed.getState().items[0].id); });
    expect(screen.getByLabelText('Notifications')).toHaveTextContent('Marco · done');
    try {
      act(() => vi.advanceTimersByTime(5_000));
      expect(screen.getByLabelText('Notifications')).toBeEmptyDOMElement();
      expect(feed.getState().lastDone).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('renders markup in asks as text', async () => {
    const { feed } = await setup([ask('h', 'Marco', { ask: '<b>bold</b>' })]);
    show(feed);
    expect(screen.getByText('<b>bold</b>')).toBeInTheDocument();
  });

  it('sync line: ↻ runs the command, running shows elapsed and done sources, errors show details', async () => {
    const { feed, runRefresh } = await setup([ask('a', 'Marco')]);
    show(feed);
    act(() => feed.getState().setRefreshConfig('claude -p "go"', 60));
    fireEvent.click(screen.getByRole('button', { name: /^refresh$/i }));
    await waitFor(() => expect(runRefresh).toHaveBeenCalledTimes(1));
    act(() => feed.getState().setRefresh({ state: 'running', at: new Date().toISOString(), error: null, done: ['slack'] }));
    expect(screen.getByText('Asking Claude Code… 0:00 · Slack ✓')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^refresh$/i })).toBeDisabled();
    act(() => feed.getState().setRefresh({ state: 'error', at: new Date(Date.now() + 1000).toISOString(), error: 'Exited with 127\nclaude: command not found' }));
    expect(screen.getByText('Last refresh failed')).toBeInTheDocument();
    expect(screen.getByText(/claude: command not found/)).toBeInTheDocument();
  });

  it('counts the seconds while a run is going', async () => {
    const { feed } = await setup([ask('a', 'Marco')]);
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    try {
      show(feed);
      act(() => feed.getState().setRefresh({ state: 'running', at: new Date().toISOString(), error: null }));
      act(() => vi.advanceTimersByTime(3_000));
      expect(screen.getByText('Asking your AI… 0:03')).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('without a refresh command: nothing to press while the list is fresh; once it is old, the way to refresh on its own', async () => {
    const { feed, runRefresh } = await setup([ask('a', 'Marco')]);
    const { onConnect } = show(feed);
    expect(screen.getByText(/^Updated just now/)).toBeInTheDocument();
    for (const name of [/^refresh/i, /connect an ai/i]) expect(screen.queryByRole('button', { name })).toBeNull();
    act(() => feed.setState((s) => ({ syncs: s.syncs.map((x) => ({ ...x, lastSyncedAt: hoursAgo(5.5) })) })));
    expect(screen.getByText('Not updated for 5 h')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh on its own…' }));
    expect(onConnect).toHaveBeenCalledTimes(1);
    expect(runRefresh).not.toHaveBeenCalled();
  });

  it('folds to its title, with the count, and stays folded on the next visit', async () => {
    const { feed } = await setup([ask('a', 'Marco')]);
    show(feed);
    fireEvent.click(screen.getByRole('button', { name: /^Waiting on you/ }));
    await waitFor(() => expect(screen.queryByText('Ask a')).toBeNull());
    expect(screen.queryByText(/^Updated just now/)).toBeNull();
    cleanup();
    show(feed);
    const title = screen.getByRole('button', { name: /^Waiting on you/ });
    expect(title).toHaveAttribute('aria-expanded', 'false');
    expect(title).toHaveTextContent('1');
    expect(screen.queryByText('Ask a')).toBeNull();
    fireEvent.click(title);
    expect(screen.getByText('Ask a')).toBeInTheDocument();
  });

  describe('after two Not relevant for the same person in one source', () => {
    const twice = async () => {
      const s = await setup([ask('a', 'Noor Haddad', { ask: 'Join the lunch poll' }), ask('b', 'Noor Haddad', { ask: 'Read the release digest' }), ask('c', 'Noor Haddad', { ask: 'Approve the budget' })]);
      show(s.feed);
      const mute = (title: string) => act(() => s.feed.getState().mute(s.feed.getState().items.find((i) => i.title === title)!.id, 'similar'));
      await mute('Join the lunch poll');
      expect(screen.queryByText(/^You marked/)).toBeNull();
      await mute('Read the release digest');
      return s;
    };

    it('offers to mute them there; Undo takes it back', async () => {
      const { feed } = await twice();
      expect(screen.getByText('You marked 2 rows from Noor Haddad Not relevant.')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Mute Noor in Slack' }));
      await waitFor(() => expect(screen.queryByText('Approve the budget')).toBeNull());
      expect(screen.queryByText(/^You marked/)).toBeNull();
      expect(screen.getByLabelText('Notifications')).toHaveTextContent('Noor Haddad in Slack · muted');
      await act(() => feed.getState().undoDone());
      expect(screen.getByText('Approve the budget')).toBeInTheDocument();
    });

    it('takes no for an answer, for good', async () => {
      const { feed } = await twice();
      fireEvent.click(screen.getByRole('button', { name: 'No, keep them' }));
      expect(screen.queryByText(/^You marked/)).toBeNull();
      cleanup();
      show(feed);
      expect(screen.getByText('Approve the budget')).toBeInTheDocument();
      expect(screen.queryByText(/^You marked/)).toBeNull();
    });
  });

  describe('on the web build (no MCP server, no refresh command)', () => {
    const showWeb = (feed: FeedStore) => render(
      <SyncControllerContext.Provider value={{} as SyncController}>
        <FeedProvider store={feed}><WaitingSection openExternal={vi.fn()} openNote={vi.fn()} onConnect={vi.fn()} /></FeedProvider>
      </SyncControllerContext.Provider>,
    );

    it('never synced: says the AI connects in the desktop app, with no button that cannot work', async () => {
      const { feed } = await setup();
      showWeb(feed);
      expect(screen.getByText('Connect an AI in the desktop app to see who is waiting on you')).toBeInTheDocument();
      expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Waiting on you', 'Not now']); // the first folds the section
      fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
      expect(document.querySelector('[data-home-setup]')).toBeNull();
      expect(screen.getByText('Connect an AI in the desktop app to see who is waiting on you').closest('.an-empty')).not.toHaveClass('an-empty--framed');
      expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Waiting on you']);
    });

    it("the desktop app's list shows, without Refresh or Connect AI", async () => {
      const { feed } = await setup([ask('a', 'Marco')]);
      showWeb(feed);
      expect(screen.getByText('Marco')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^refresh$/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /connect an? ai/i })).not.toBeInTheDocument();
    });
  });

  describe('empty states', () => {

    it('"Not now" turns the card into one quiet line, remembered on this device; its button still connects', async () => {
      const { feed } = await setup();
      const first = show(feed);
      fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
      expect(document.querySelector('[data-home-setup]')).toBeNull();
      expect(document.querySelector('[data-home-later]')).toHaveTextContent('Connect an AI to see who is waiting on you');
      fireEvent.click(screen.getByRole('button', { name: 'Connect an AI' }));
      expect(first.onConnect).toHaveBeenCalledTimes(1);
      cleanup();
      show(feed);
      expect(document.querySelector('[data-home-later]')).toHaveTextContent('Connect an AI to see who is waiting on you');
      expect(screen.queryByRole('button', { name: 'Not now' })).toBeNull();
    });

    it('after "Not now", Claude Code alone stays quiet; setting a refresh command brings the Ready card back', async () => {
      const { feed } = await setup();
      show(feed);
      act(() => feed.getState().setClaudePath('/opt/homebrew/bin/claude'));
      fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
      expect(screen.queryByRole('button', { name: /use claude code/i })).toBeNull();
      act(() => feed.getState().setRefreshConfig('claude -p "go"', 60));
      expect(screen.getByText(/ready to ask claude code/i)).toBeInTheDocument();
    });

    it('"Not now" from the keyboard leaves focus on the quiet line\'s button', async () => {
      const { feed } = await setup();
      show(feed);
      const notNow = screen.getByRole('button', { name: 'Not now' });
      notNow.focus();
      fireEvent.click(notNow);
      await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Connect an AI' })));
    });

    it('never synced, no command: asks to connect an AI', async () => {
      const { feed } = await setup();
      const { onConnect } = show(feed);
      expect(screen.getByText('Connect an AI to see who is waiting on you')).toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: /connect an ai/i })).toHaveLength(1); // the card's, not a second in the header
      fireEvent.click(screen.getAllByRole('button', { name: /connect an ai/i })[0]);
      expect(onConnect).toHaveBeenCalled();
    });

    it('Claude Code installed: one click to use it', async () => {
      const { feed, enableClaudeCode, runRefresh } = await setup();
      show(feed);
      act(() => feed.getState().setClaudePath('/opt/homebrew/bin/claude'));
      fireEvent.click(screen.getByRole('button', { name: /use claude code/i }));
      await waitFor(() => expect(runRefresh).toHaveBeenCalledTimes(1));
      expect(enableClaudeCode).toHaveBeenCalledTimes(1);
    });

    it('command set, nothing back yet: ready to ask it', async () => {
      const { feed, runRefresh } = await setup();
      show(feed);
      act(() => feed.getState().setRefreshConfig('claude -p "go"', 60));
      expect(screen.getByText(/ready to ask claude code/i)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /refresh now/i }));
      await waitFor(() => expect(runRefresh).toHaveBeenCalledTimes(1));
    });

    it('synced and nobody waiting', async () => {
      const { feed } = await setup([]);
      show(feed);
      expect(screen.getByText('Nobody is waiting on you')).toBeInTheDocument();
    });

    it('first run in progress: only the status line', async () => {
      const { feed } = await setup();
      show(feed);
      act(() => feed.getState().setRefresh({ state: 'running', at: new Date().toISOString(), error: null }));
      expect(screen.getByText('Asking your AI… 0:00')).toBeInTheDocument();
      expect(screen.queryByText(/connect an ai to see/i)).toBeNull();
      expect(screen.queryByText(/nobody is waiting/i)).toBeNull();
    });
  });
});
