import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { askData, feed as item, task } from '../../lib/home/fixtures';
import { logDone } from '../../lib/home/dayEnd';
import { createFeedStore } from '../../stores/useFeedStore';
import { FeedProvider } from '../../stores/FeedContext';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import type { TaskItem } from '../../lib/tasks/types';
import { NavProvider, useNav } from '../../stores/NavContext';
import type { ViewTarget } from '../../lib/nav/target';
import { DayDone } from './DayDone';

let captured: ViewTarget | null = null;
function NavProbe() { captured = useNav().currentTarget; return null; }

const TODAY = '2026-12-16';
const at = (h: number) => new Date(2026, 11, 16, h);
beforeEach(() => localStorage.clear());

async function mount(tasks: TaskItem[], now: Date, meetingsLeft = 0, withFeed = false) {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const store = createWorkspaceStore(repos, 'page');
  store.setState({ tasks });
  const line = <NavProvider><NavProbe /><WorkspaceProvider store={store}><DayDone today={TODAY} now={now} meetingsLeft={meetingsLeft} /></WorkspaceProvider></NavProvider>;
  if (!withFeed) return render(line);
  const feed = createFeedStore(repos.feed, { captureBlock: async () => {}, loadTasks: async () => {}, today: () => TODAY, runRefresh: async () => {} });
  feed.setState({ closed: [item('a1', askData(), { title: 'Approve the mockups', who: 'Ada', status: 'dismissed', closedAt: at(11).toISOString() })] });
  return render(<FeedProvider store={feed}>{line}</FeedProvider>);
}

const open = [task('1', 'n', '2026-12-14', { text: 'Send the report' }), task('2', 'n', TODAY, { text: 'Book the venue' }), task('3', 'n', TODAY, { text: 'Still open' })];
const ticked = open.map((t) => (t.taskId === '3' ? t : { ...t, state: 'done' as const }));

describe('DayDone', () => {
  it('in the evening, says on one line how much got done, an overdue to-do and an ask included', async () => {
    logDone(open, ticked, TODAY);
    await mount(ticked, at(18), 0, true);
    expect(screen.getByRole('region', { name: 'Done today' })).toHaveTextContent(/^Done today 3$/);
  });

  it('opens on what it was, one line each, and a to-do leads to its note', async () => {
    logDone(open, ticked, TODAY);
    await mount(ticked, at(18), 0, true);
    fireEvent.click(screen.getByRole('button', { name: 'Done today 3', expanded: false }));
    expect(screen.getAllByRole('listitem').map((li) => li.querySelector('.also-row__text')?.textContent)).toEqual(['Send the report', 'Book the venue', 'Approve the mockups']);
    expect(within(screen.getAllByRole('listitem')[2]).getByText('Ada')).toBeInTheDocument();
    expect(screen.getByText('Approve the mockups')).toHaveAttribute('data-tooltip', 'Approve the mockups'); // its row may cut it
    fireEvent.click(screen.getByRole('button', { name: 'Send the report' }));
    expect(captured).toMatchObject({ kind: 'object', objectId: 'n' });
  });

  it('waits for the evening, and for the last meeting', async () => {
    const { container, unmount } = await mount(ticked, at(16));
    expect(container).toBeEmptyDOMElement();
    unmount();
    expect((await mount(ticked, at(18), 1)).container).toBeEmptyDOMElement();
  });

  it('says nothing when nothing got done', async () => {
    expect((await mount(open, at(21))).container).toBeEmptyDOMElement();
  });
});
