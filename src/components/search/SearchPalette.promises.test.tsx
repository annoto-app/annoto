import { afterEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { createStore } from 'zustand/vanilla';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { createFeedStore } from '../../stores/useFeedStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { FeedProvider } from '../../stores/FeedContext';
import { NavProvider, useNav } from '../../stores/NavContext';
import { ListenProvider } from '../../stores/ListenContext';
import type { ListenState } from '../../stores/useListenStore';
import type { ModelState } from '../../lib/listen/types';
import { DictationProvider } from '../../stores/DictationContext';
import type { DictationStore } from '../../stores/useDictationStore';
import { todayIso } from '../../lib/date/day';
import { Toaster } from '../toast/Toaster';
import { useToasts } from '../toast/toastStore';
import { SearchPalette } from './SearchPalette';

type Sent = { text: string; context: { title: string; day: string; people: string[] } };

/** Opens the note, so it is the one on screen. */
function OpenNote({ id }: { id: string }) {
  const { openTarget, currentTarget } = useNav();
  if (currentTarget.kind !== 'object') queueMicrotask(() => openTarget({ kind: 'object', objectId: id }));
  return null;
}

async function setup({ model = { state: 'ready' } as ModelState, withFeed = true } = {}) {
  (globalThis as { isTauri?: boolean }).isTauri = true;
  const sent: Sent[] = [];
  mockIPC((cmd, args) => {
    if (cmd !== 'notes_promises') return null;
    sent.push(args as Sent);
    return [{ direction: 'mine', who: 'Ines', what: 'Send the offsite budget', due: null, quote: null }];
  });
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const s = createWorkspaceStore(repos, pageTypeId);
  const budget = await s.getState().createObject(pageTypeId);
  await s.getState().renameObject(budget, 'Budget call');
  await s.getState().saveDoc(budget, { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'I send Ines the offsite budget.' }] }] });
  await s.getState().loadObjects();
  await s.getState().loadObjectTypes();
  const feed = createFeedStore(repos.feed, { captureBlock: s.getState().captureBlock, loadTasks: s.getState().loadTasks, today: todayIso, runRefresh: async () => {}, enableClaudeCode: async () => ({ refreshCommand: '', intervalMin: 60 }) });
  const listen = createStore<ListenState>(() => ({ summaryModel: model }) as unknown as ListenState);
  const dictation = createStore(() => ({ phase: 'idle', toggle: () => {} })) as unknown as DictationStore;
  useToasts.setState({ toasts: [] });
  const palette = (
    <NavProvider><WorkspaceProvider store={s}><ListenProvider store={listen}><DictationProvider store={dictation}>
      <OpenNote id={budget} /><SearchPalette open onClose={() => {}} /><Toaster />
    </DictationProvider></ListenProvider></WorkspaceProvider></NavProvider>
  );
  render(withFeed ? <FeedProvider store={feed}>{palette}</FeedProvider> : palette);
  return { sent, feed, budget };
}

afterEach(() => { clearMocks(); delete (globalThis as { isTauri?: boolean }).isTauri; });

const type = (text: string) => fireEvent.change(screen.getByRole('textbox'), { target: { value: text } });

describe('SearchPalette › Find promises', () => {
  it('reads the note on screen and puts what it promises on the Home, saying so', async () => {
    const { sent, feed } = await setup();
    type('promises');
    const entry = await screen.findByRole('option', { name: /Find promises in “Budget call”/ });
    await act(async () => { fireEvent.click(entry); });
    await waitFor(() => expect(feed.getState().items.map((i) => i.title)).toEqual(['Send the offsite budget']));
    expect(sent[0]).toEqual({ text: 'I send Ines the offsite budget.', context: { title: 'Budget call', day: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), people: [] } });
    expect(await screen.findByText('1 promise of yours on the Home')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open Home' })).toBeInTheDocument();
  });

  it('says why when the writing model is not there yet, and asks nothing', async () => {
    const { sent } = await setup({ model: { state: 'downloading', progress: 0.4 } });
    type('find promises');
    await act(async () => { fireEvent.click(await screen.findByRole('option', { name: /Find promises/ })); });
    expect(await screen.findByText(/The writing model is downloading \(40%\)/)).toBeInTheDocument();
    expect(sent).toHaveLength(0);
  });

  it.each([
    ['the Home’s feed', { withFeed: false }],
    ['a writing model on this computer', { model: { state: 'unavailable' } as ModelState }],
  ])('is not offered without %s', async (_, options) => {
    await setup(options);
    type('promises');
    expect((await screen.findAllByRole('option')).length).toBeGreaterThan(0);
    expect(screen.queryByRole('option', { name: /Find promises/ })).toBeNull();
  });
});
