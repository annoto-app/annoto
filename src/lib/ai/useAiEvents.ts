import { useEffect } from 'react';
import { listen } from '@tauri-apps/api/event';
import type { FeedStore } from '../../stores/useFeedStore';
import type { RefreshStatus } from '../feed/types';
import { getAccounts, getAiSettings, getRefreshStatus, type RefreshEvent } from './client';

export function toRefreshStatus(e: RefreshEvent): RefreshStatus {
  return { state: e.state, at: new Date(e.atMs).toISOString(), error: e.error };
}

/** Keep the feed's accounts, and how their runs stand, in step with Rust. No-op outside Tauri. */
export function useAiEvents(feed: FeedStore): void {
  useEffect(() => {
    if (!('__TAURI_INTERNALS__' in window)) return;
    let alive = true;
    const warn = (e: unknown) => console.warn('Annoto could not read the AI accounts.', e);
    const readAccounts = () => getAccounts().then((accounts) => { if (alive) feed.getState().setAccounts(accounts); });
    void Promise.all([getAiSettings(), getRefreshStatus(), readAccounts()])
      .then(([settings, runs]) => {
        if (!alive) return;
        feed.getState().setIntervalMin(settings.intervalMin);
        for (const run of runs) feed.getState().setRun(run.account, toRefreshStatus(run));
      })
      .catch(warn);
    const unlisten = listen<RefreshEvent>('ai://refresh', ({ payload }) => {
      feed.getState().setRun(payload.account, toRefreshStatus(payload));
      if (payload.state === 'running') return;
      void feed.getState().load();
      readAccounts().catch(warn); // a run also reads who is signed in and what is connected
    });
    return () => {
      alive = false;
      void unlisten.then((f) => f());
    };
  }, [feed]);
}
