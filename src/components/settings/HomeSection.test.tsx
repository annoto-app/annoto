import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createFeedStore } from '../../stores/useFeedStore';
import { FeedProvider } from '../../stores/FeedContext';
import { todayIso } from '../../lib/date/day';
import { HomeSection } from './HomeSection';
import { homeNudgeAt, homeNudgeOn, setRemindersOn } from '../../lib/reminders/prefs';
import { dailyPromisePass, promisesAfterMeetings } from '../../lib/home/prefs';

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
    const list = screen.getByRole('list', { name: 'Hidden from the Home' });
    expect(within(list).getByText('Everything from Noor Haddad in Slack')).toBeInTheDocument();
    expect(within(list).getByText('“Join the lunch poll” and similar')).toBeInTheDocument();
    expect(within(list).getByText(/^Jordan Reyes · any source · since /)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show again: Everything from Noor Haddad in Slack' }));
    await waitFor(() => expect(screen.queryByText('Everything from Noor Haddad in Slack')).toBeNull());
    expect(feed.getState().items.map((i) => i.externalId)).toEqual(['d']);
  });

  describe('morning nudge', () => {
    afterEach(() => localStorage.clear());

    it('on by default at 9:00; the time can change; off hides the time', async () => {
      const feed = await setup();
      render(<FeedProvider store={feed}><HomeSection /></FeedProvider>);
      const toggle = screen.getByRole('switch', { name: 'Nudge me about the day' });
      expect(toggle).toBeChecked();
      fireEvent.change(screen.getByLabelText('At'), { target: { value: '08:15' } });
      expect(homeNudgeAt()).toBe('08:15');
      fireEvent.click(toggle);
      expect(homeNudgeOn()).toBe(false);
      expect(screen.queryByLabelText('At')).toBeNull();
    });

    it('with reminders off, says to turn them on first', async () => {
      setRemindersOn(false);
      const feed = await setup();
      render(<FeedProvider store={feed}><HomeSection /></FeedProvider>);
      expect(screen.getByRole('switch', { name: 'Nudge me about the day' })).toBeDisabled();
      expect(screen.getByText(/turn them on in General first/)).toBeInTheDocument();
    });
  });

  it('promise finding after meetings is on by default and can be turned off', async () => {
    const feed = await setup();
    render(<FeedProvider store={feed}><HomeSection /></FeedProvider>);
    const toggle = screen.getByRole('switch', { name: 'Find promises after a meeting' });
    expect(toggle).toBeChecked();
    fireEvent.click(toggle);
    expect(promisesAfterMeetings.get()).toBe(false);
    expect(screen.getByText(/only when you choose Find promises on a note/)).toBeInTheDocument();
    // Reading yesterday's Daily note is off until turned on.
    const daily = screen.getByRole('switch', { name: 'Find promises in yesterday’s Daily note' });
    expect(daily).not.toBeChecked();
    fireEvent.click(daily);
    expect(dailyPromisePass.get()).toBe(true);
    localStorage.clear();
  });
});
