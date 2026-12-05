import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createFeedStore } from '../../stores/useFeedStore';
import { FeedProvider } from '../../stores/FeedContext';
import { addDays, todayIso } from '../../lib/date/day';
import { weekStart } from '../../lib/review/week';
import { formatDueLabel } from '../../lib/tasks/format';
import { WeekPromises } from './WeekPromises';

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const feed = createFeedStore(repos.feed, {
    captureBlock: async () => {}, loadTasks: async () => {}, today: todayIso,
    runRefresh: async () => {}, enableClaudeCode: async () => ({ refreshCommand: '', intervalMin: 60 }),
  });
  return feed;
}

describe('WeekPromises', () => {
  it('lists yours still to keep with when due, the ones kept this week, and what others owe you; a row opens its note', async () => {
    const feed = await setup();
    const note = { id: 'm1', title: 'Budget review', day: todayIso(), people: ['Maya Chen', 'Sam Lee'] };
    await feed.getState().proposePromises(note, [
      { direction: 'mine', who: 'Maya', what: 'Send the final headcount', due: addDays(todayIso(), 1), quote: null },
      { direction: 'mine', who: 'Maya', what: 'Book the room', due: null, quote: null },
      { direction: 'theirs', who: 'Sam', what: 'Book the train', due: null, quote: null },
    ]);
    await feed.getState().dismiss(feed.getState().items.find((i) => i.title === 'Book the room')!.id);
    const openObject = vi.fn();
    render(<FeedProvider store={feed}><WeekPromises start={weekStart(todayIso())} today={todayIso()} now={new Date()} openObject={openObject} /></FeedProvider>);

    expect(screen.getByRole('heading', { name: /promises/i })).toHaveTextContent('3');
    const keep = screen.getByRole('group', { name: 'Still yours to keep' });
    expect(within(keep).getByRole('button', { name: /Maya Chen Send the final headcount/ })).toBeInTheDocument();
    expect(within(keep).getByText(formatDueLabel(addDays(todayIso(), 1), todayIso()))).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'Kept' })).getByText(/^done \w{3}$/)).toBeInTheDocument();
    const owed = screen.getByRole('group', { name: 'Owed to you' });
    fireEvent.click(within(owed).getByRole('button', { name: /Sam Lee Book the train/ }));
    expect(openObject).toHaveBeenCalledWith('m1');
  });

  it('is absent when the week holds no promise, or without the Home', async () => {
    const feed = await setup();
    const { container } = render(<FeedProvider store={feed}><WeekPromises start={weekStart(todayIso())} today={todayIso()} now={new Date()} openObject={vi.fn()} /></FeedProvider>);
    expect(container).toBeEmptyDOMElement();
    const { container: bare } = render(<WeekPromises start={weekStart(todayIso())} today={todayIso()} now={new Date()} openObject={vi.fn()} />);
    expect(bare).toBeEmptyDOMElement();
  });
});
