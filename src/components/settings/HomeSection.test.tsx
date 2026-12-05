import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createFeedStore } from '../../stores/useFeedStore';
import { FeedProvider } from '../../stores/FeedContext';
import { todayIso } from '../../lib/date/day';
import { HomeSection } from './HomeSection';

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const feed = createFeedStore(repos.feed, { captureBlock: async () => {}, loadTasks: async () => {}, today: todayIso, runRefresh: async () => {}, enableClaudeCode: async () => ({ refreshCommand: '', intervalMin: 60 }) });
  await feed.getState().setItems('slack', [
    { kind: 'ask', external_id: 'p', who: 'Jordan Reyes', ask: 'Join the lunch poll' },
    { kind: 'ask', external_id: 'd', who: 'Noor Haddad', ask: 'Review the deck' },
  ], null);
  return feed;
}

describe('Settings › Home', () => {
  it('says how the list fills up while nothing is hidden', async () => {
    const feed = await setup();
    render(<FeedProvider store={feed}><HomeSection /></FeedProvider>);
    expect(screen.getByText('Nothing hidden')).toBeInTheDocument();
  });

  it('lists each mute in words; Show again puts its rows back on the Home', async () => {
    const feed = await setup();
    const [poll, deck] = ['p', 'd'].map((x) => feed.getState().items.find((i) => i.externalId === x)!.id);
    await feed.getState().mute(poll, 'similar');
    await feed.getState().mute(deck, 'person');
    render(<FeedProvider store={feed}><HomeSection /></FeedProvider>);
    const list = screen.getByRole('list');
    expect(within(list).getByText('Everything from Noor Haddad in Slack')).toBeInTheDocument();
    expect(within(list).getByText('“Join the lunch poll” and similar')).toBeInTheDocument();
    expect(within(list).getByText(/^Jordan Reyes · any source · since /)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show again: Everything from Noor Haddad in Slack' }));
    await waitFor(() => expect(screen.queryByText('Everything from Noor Haddad in Slack')).toBeNull());
    expect(feed.getState().items.map((i) => i.externalId)).toEqual(['d']);
  });
});
