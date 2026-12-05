import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { createStore } from 'zustand/vanilla';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { ListenProvider } from '../../stores/ListenContext';
import type { ListenState } from '../../stores/useListenStore';
import type { ModelState } from '../../lib/listen/types';
import type { AskClient, ModelAnswer } from '../../lib/ai/ask';
import type { TaskItem } from '../../lib/tasks/types';
import type { WeekReview } from './useWeekReview';
import { WeekRecap } from './WeekRecap';
import { useWeekRecap } from './useWeekRecap';
import { createFeedStore } from '../../stores/useFeedStore';
import { FeedProvider } from '../../stores/FeedContext';

type Asked = { question: string; notes: { title: string; text: string }[] };

const task = (text: string): TaskItem => ({ taskId: text, objectId: 'n1', text, state: 'done', date: '2026-12-01', kind: 'todo', sourceTitle: 'Offsite', sourceTypeId: 'page' });
const REVIEW: WeekReview = {
  tasks: { done: [{ task: task('Send the report'), times: 1 }], overdue: [], open: [] },
  meetings: [{ key: 'm', day: '2026-12-01', time: '10:00–10:30', title: 'Budget call', noteId: 'note', people: [] }],
  summaries: { note: 'Ines owns the budget.' },
  people: [],
  notes: { created: [], edited: [] },
};

/** The page's part: the recap of week `start`, kept by the view. */
function Harness({ start, client }: { start: string; client: AskClient }) {
  const recap = useWeekRecap(start, client);
  return <WeekRecap start={start} range="Nov 30 – Dec 6, 2026" review={REVIEW} recap={recap} />;
}

/** A client whose answers the test hands out one by one. */
function client() {
  const asked: Asked[] = [];
  const pending: ((a: ModelAnswer | Error) => void)[] = [];
  const c: AskClient = {
    ask: (question, notes) => new Promise((resolve, reject) => {
      asked.push({ question, notes });
      pending.push((a) => (a instanceof Error ? reject(a) : resolve(a)));
    }),
  };
  return { c, asked, answer: (a: ModelAnswer | Error) => act(async () => { pending.shift()?.(a); }) };
}

async function setup(model: ModelState = { state: 'ready' }, desktop = true, withPromise = false) {
  if (desktop) (globalThis as { isTauri?: boolean }).isTauri = true;
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const s = createWorkspaceStore(repos, pageTypeId);
  const listen = createStore<ListenState>(() => ({ summaryModel: model }) as unknown as ListenState);
  const ai = client();
  const feed = createFeedStore(repos.feed, { captureBlock: async () => {}, loadTasks: async () => {}, today: () => '2026-12-03', runRefresh: async () => {}, enableClaudeCode: async () => ({ refreshCommand: '', intervalMin: 60 }) });
  if (withPromise) {
    await feed.getState().proposePromises({ id: 'note', title: 'Budget call', day: '2026-12-01', people: ['Maya Chen'] }, [{ direction: 'theirs', who: 'Maya', what: 'Check the limit with finance', due: null, quote: null }]);
  }
  const view = (start: string) => <WorkspaceProvider store={s}><ListenProvider store={listen}><FeedProvider store={feed}><Harness start={start} client={ai.c} /></FeedProvider></ListenProvider></WorkspaceProvider>;
  const { rerender } = render(view('2026-11-30'));
  return { ...ai, show: (start: string) => rerender(view(start)) };
}

afterEach(() => { delete (globalThis as { isTauri?: boolean }).isTauri; });

describe('WeekRecap', () => {
  it('writes nothing until asked; then the writing model gets the week’s sections, and its paragraph shows', async () => {
    const { asked, answer } = await setup();
    expect(asked).toHaveLength(0);
    const button = screen.getByRole('button', { name: 'Write a recap' });
    button.focus();
    fireEvent.click(button);
    expect(screen.getByRole('status')).toHaveTextContent('Writing a recap on this computer…');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Writing…' })); // focus stays on the one button
    fireEvent.click(screen.getByRole('button', { name: 'Writing…' }));
    expect(asked).toHaveLength(1); // a second click while writing asks nothing
    expect(asked[0].question).toMatch(/^Recap my week of Nov 30 – Dec 6, 2026/);
    expect(asked[0].notes.map((n) => n.title)).toEqual(['To-dos done this week', 'Meetings this week']);
    expect(asked[0].notes[1].text).toBe('- Tue 10:00: Budget call. Summary: Ines owns the budget.');
    await answer({ text: ' A calm week: the report went out and Ines took the budget. ', sources: [] });
    expect(screen.getByText('A calm week: the report went out and Ines took the budget.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Write again' })).toBeInTheDocument();
  });

  it('reads the week’s promises too', async () => {
    // Found in the week shown: a promise found later belongs to a later week.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-03T10:00:00'));
    try {
      const { asked } = await setup({ state: 'ready' }, true, true);
      fireEvent.click(screen.getByRole('button', { name: 'Write a recap' }));
      expect(asked[0].notes.find((n) => n.title === 'Promises')?.text).toBe('- Still owed to me: Check the limit with finance from Maya Chen');
    } finally {
      vi.useRealTimers();
    }
  });

  it('says what went wrong and offers to try again', async () => {
    const { answer } = await setup();
    fireEvent.click(screen.getByRole('button', { name: 'Write a recap' }));
    await answer(new Error('The writing model is busy with a meeting summary. Try again when it is done.'));
    expect(screen.getByRole('alert')).toHaveTextContent('Not written: The writing model is busy with a meeting summary.');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('keeps each week’s recap to its week, one that comes after the page moved on included', async () => {
    const { answer, show } = await setup();
    fireEvent.click(screen.getByRole('button', { name: 'Write a recap' }));
    show('2026-12-07');
    await answer({ text: 'Last week’s recap.', sources: [] });
    expect(screen.queryByText('Last week’s recap.')).toBeNull();
    expect(screen.getByRole('button', { name: 'Write a recap' })).toBeInTheDocument();
    show('2026-11-30');
    expect(screen.getByText('Last week’s recap.')).toBeInTheDocument();
  });

  it('says what it needs until the model is downloaded, and is not offered where the model cannot run', async () => {
    await setup({ state: 'downloading', progress: 0.42 });
    expect(screen.getByRole('status')).toHaveTextContent('The writing model is downloading (42%).');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('is not offered in a browser', async () => {
    await setup({ state: 'ready' }, false);
    expect(screen.queryByRole('region', { name: 'Recap' })).toBeNull();
  });
});
