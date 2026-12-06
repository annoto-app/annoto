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
import { NavProvider } from '../../stores/NavContext';
import { ListenProvider } from '../../stores/ListenContext';
import type { ListenState } from '../../stores/useListenStore';
import type { ModelState } from '../../lib/listen/types';
import { todayIso } from '../../lib/date/day';
import { Toaster } from '../toast/Toaster';
import { useToasts } from '../toast/toastStore';
import { ObjectActions } from './ObjectActions';

async function setup({ model = { state: 'ready' } as ModelState, withFeed = true } = {}) {
  (globalThis as { isTauri?: boolean }).isTauri = true;
  const sent: unknown[] = [];
  mockIPC((cmd, args) => {
    if (cmd !== 'notes_promises') return null;
    sent.push(args);
    return [{ direction: 'theirs', who: 'Noor', what: 'Send the venue quote', due: null, quote: null }];
  });
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const s = createWorkspaceStore(repos, pageTypeId);
  const id = await s.getState().createObject(pageTypeId, 'Offsite');
  await s.getState().saveDoc(id, { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Waiting for Noor to send the venue quote.' }] }] });
  await s.getState().loadObjects();
  await s.getState().loadObjectTypes();
  const feed = createFeedStore(repos.feed, { captureBlock: s.getState().captureBlock, loadTasks: s.getState().loadTasks, today: todayIso, runRefresh: async () => {}, enableClaudeCode: async () => ({ refreshCommand: '', intervalMin: 60 }) });
  const listen = createStore<ListenState>(() => ({ summaryModel: model }) as unknown as ListenState);
  useToasts.setState({ toasts: [] });
  const object = s.getState().objects.find((o) => o.id === id)!;
  const actions = (
    <NavProvider initial={{ kind: 'object', objectId: id }}><WorkspaceProvider store={s}><ListenProvider store={listen}>
      <ObjectActions object={object} onConvert={() => {}} /><Toaster />
    </ListenProvider></WorkspaceProvider></NavProvider>
  );
  render(withFeed ? <FeedProvider store={feed}>{actions}</FeedProvider> : actions);
  return { sent, feed };
}

afterEach(() => { clearMocks(); delete (globalThis as { isTauri?: boolean }).isTauri; });

const openMenu = () => fireEvent.click(screen.getByRole('button', { name: 'More' }));

describe('ObjectActions › Find promises', () => {
  it('reads the note and puts what was promised on the Home, as ⌘K does', async () => {
    const { sent, feed } = await setup();
    openMenu();
    await act(async () => { fireEvent.click(screen.getByRole('menuitem', { name: 'Find promises' })); });
    await waitFor(() => expect(feed.getState().items.map((i) => [i.title, i.data.kind])).toEqual([['Send the venue quote', 'owed']]));
    expect(sent).toHaveLength(1);
    expect(await screen.findByText('1 promise to you on the Home')).toBeInTheDocument();
  });

  it.each([
    ['the Home’s feed', { withFeed: false }],
    ['a writing model on this computer', { model: { state: 'unavailable' } as ModelState }],
  ])('is not offered without %s', async (_, options) => {
    await setup(options);
    openMenu();
    expect(screen.getByRole('menuitem', { name: 'Version history…' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Find promises' })).toBeNull();
  });
});
