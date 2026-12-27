import { describe, it, expect, vi } from 'vitest';
import { act, render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { createFeedStore } from '../../stores/useFeedStore';
import { FeedProvider } from '../../stores/FeedContext';
import { extractTodos } from '../../lib/editor/doc';
import { todayIso } from '../../lib/date/day';
import { testAccount } from '../../lib/ai/testAccount';
import { OthersSection } from './OthersSection';

const daysAgo = (d: number) => new Date(Date.now() - d * 864e5).toISOString();

async function setup(items: unknown[]) {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const ws = createWorkspaceStore(repos, pageTypeId);
  await ws.getState().loadObjects();
  await ws.getState().loadObjectTypes();
  const feed = createFeedStore(repos.feed, {
    captureBlock: ws.getState().captureBlock, loadTasks: ws.getState().loadTasks, today: todayIso,
    runRefresh: async () => {},
  });
  await feed.getState().setItems('gmail', items, 'Claude Code');
  const open = { openExternal: vi.fn(), openNote: vi.fn() };
  render(<FeedProvider store={feed}><OthersSection {...open} /></FeedProvider>);
  return { ws, feed, open };
}

const owed = (id: string, who: string, extra: Record<string, unknown> = {}) => ({ kind: 'owed', external_id: id, who, title: `Owed ${id}`, occurred_at: daysAgo(1), ...extra });

describe('OthersSection', () => {
  it('is absent while nobody owes the person anything, asks included', async () => {
    await setup([{ kind: 'ask', external_id: 'a', who: 'Noor', ask: 'Reply to Noor' }]);
    expect(screen.queryByRole('heading', { name: /waiting on others/i })).toBeNull();
  });

  it('one row per person who owes something, the longest waiting first, with how long', async () => {
    await setup([owed('q', 'Noor', { title: 'Send the venue quote', occurred_at: daysAgo(4) }), owed('r', 'Priya'), owed('s', 'noor ')]);
    expect(screen.getByRole('heading', { name: /waiting on others/i })).toHaveTextContent('2');
    const lines = screen.getAllByRole('button', { name: /noor|priya/i });
    expect(lines.map((l) => l.textContent)).toEqual([expect.stringMatching(/^Noor.*\+1.*Send the venue quote$/), expect.stringMatching(/^Priya/)]);
    expect(within(lines[0].closest('li')!).getByLabelText('waiting 4 days')).toBeInTheDocument();
  });

  it('shows 3 people, and the others on a click', async () => {
    await setup(Array.from({ length: 6 }, (_, i) => owed(`q${i}`, `Person ${i}`)));
    expect(screen.getAllByText(/^Person \d$/)).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: '+3 more people' }));
    expect(screen.getAllByText(/^Person \d$/)).toHaveLength(6);
  });

  it('is under the same headings as Waiting on you', async () => {
    const { feed } = await setup([owed('q', 'Noor')]);
    await act(() => feed.getState().setItems('slack@b2', [owed('r', 'Priya')], 'Codex'));
    act(() => feed.getState().setAccounts([testAccount({ role: 'Personal' }), testAccount({ id: 'b2', role: 'Work' })]));
    expect(screen.getAllByRole('list').map((l) => l.getAttribute('aria-label'))).toEqual(['Work', 'Personal']);
    expect(within(screen.getByRole('list', { name: 'Work' })).getByText('Priya')).toBeInTheDocument();
  });

  it('Follow up opens the thread; T makes a to-do to chase them; Done closes it', async () => {
    const { ws, feed, open } = await setup([owed('q', 'Noor', { title: 'Send the venue quote', url: 'https://mail.example.com/q' }), owed('r', 'Priya')]);
    const row = screen.getByText('Send the venue quote').closest('li')!;
    fireEvent.click(within(row).getByRole('button', { name: 'Follow up in Email' }));
    expect(open.openExternal).toHaveBeenCalledWith('https://mail.example.com/q');

    await feed.getState().toDaily(feed.getState().items.find((i) => i.who === 'Noor')!.id);
    const st = ws.getState();
    const daily = st.objects.find((o) => o.typeId === st.dailyNoteTypeId && o.title === todayIso())!;
    expect(extractTodos(await st.getDoc(daily.id)).some((t) => t.text.startsWith('Follow up with Noor: Send the venue quote'))).toBe(true);

    fireEvent.click(within(screen.getByText('Owed r').closest('li')!).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: /waiting on others/i })).toBeNull());
  });
});
