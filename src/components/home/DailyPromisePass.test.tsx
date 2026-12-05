import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render } from '@testing-library/react';
import { clearMocks, mockIPC } from '@tauri-apps/api/mocks';
import { createStore } from 'zustand/vanilla';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import { createFeedStore } from '../../stores/useFeedStore';
import { WorkspaceProvider } from '../../stores/WorkspaceContext';
import { FeedProvider } from '../../stores/FeedContext';
import { ListenProvider } from '../../stores/ListenContext';
import type { ListenState } from '../../stores/useListenStore';
import { dailyPassDay, dailyPromisePass } from '../../lib/home/prefs';
import { DailyPromisePass } from './DailyPromisePass';

const TODAY = '2026-12-05';
const YESTERDAY = '2026-12-04';
const MINUTE = 60_000;

async function setup({ on = true, status = 'idle' as ListenState['status'], busyModel = false } = {}) {
  (globalThis as { isTauri?: boolean }).isTauri = true;
  const asked: { text: string; context: { day: string } }[] = [];
  mockIPC((cmd, args) => {
    if (cmd !== 'notes_promises') return null;
    asked.push(args as (typeof asked)[number]);
    if (busyModel) throw new Error('The writing model is busy. Try again when it is done.');
    return [{ direction: 'mine', who: 'Noor', what: 'Send the slides', due: TODAY, quote: null }];
  });
  dailyPromisePass.set(on);
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const ws = createWorkspaceStore(repos, pageTypeId);
  await ws.getState().loadObjectTypes();
  const daily = await ws.getState().createObject(ws.getState().dailyNoteTypeId!, YESTERDAY);
  await ws.getState().saveDoc(daily, { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'I send Noor the slides tomorrow.' }] }] });
  await ws.getState().loadObjects();
  const feed = createFeedStore(repos.feed, { captureBlock: async () => {}, loadTasks: async () => {}, today: () => TODAY, runRefresh: async () => {}, enableClaudeCode: async () => ({ refreshCommand: '', intervalMin: 60 }) });
  const listen = createStore<ListenState>(() => ({ status, summarizing: null, summaryModel: { state: 'ready' } }) as unknown as ListenState);
  render(
    <WorkspaceProvider store={ws}><FeedProvider store={feed}><ListenProvider store={listen}><DailyPromisePass /></ListenProvider></FeedProvider></WorkspaceProvider>,
  );
  return { asked, feed };
}

/** Let `ms` pass, and the pass's awaits settle. */
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

describe('DailyPromisePass', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(new Date(`${TODAY}T10:00:00`));
    localStorage.clear();
  });
  afterEach(() => {
    vi.useRealTimers();
    clearMocks();
    delete (globalThis as { isTauri?: boolean }).isTauri;
  });

  it('after a few idle minutes, reads yesterday’s Daily note once, and its promises go to the Home', async () => {
    const { asked, feed } = await setup();
    await wait(4 * MINUTE);
    expect(asked).toHaveLength(0);
    await wait(2 * MINUTE);
    expect(asked).toEqual([expect.objectContaining({ text: 'I send Noor the slides tomorrow.', context: expect.objectContaining({ day: YESTERDAY }) })]);
    expect(feed.getState().items.map((i) => i.title)).toEqual(['Send the slides']);
    expect(dailyPassDay()).toBe(TODAY);
    await wait(30 * MINUTE);
    expect(asked).toHaveLength(1);
  });

  it('a key in Annoto puts it off: it waits for idle', async () => {
    const { asked } = await setup();
    await wait(4 * MINUTE);
    fireEvent.keyDown(window, { key: 'a' });
    await wait(4 * MINUTE);
    expect(asked).toHaveLength(0);
    await wait(2 * MINUTE);
    expect(asked).toHaveLength(1);
  });

  it('stays quiet when off', async () => {
    const off = await setup({ on: false });
    await wait(10 * MINUTE);
    expect(off.asked).toHaveLength(0);
  });

  it('never while a meeting is recorded', async () => {
    const { asked } = await setup({ status: 'recording' });
    await wait(10 * MINUTE);
    expect(asked).toHaveLength(0);
  });

  it('the model busy: tries again on the next idle minutes, then leaves the day alone', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { asked } = await setup({ busyModel: true });
    await wait(5 * MINUTE);
    expect(asked).toHaveLength(1);
    await wait(10 * MINUTE);
    expect(asked).toHaveLength(3);
    expect(dailyPassDay()).toBe(TODAY);
  });
});
