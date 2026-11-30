import { useEffect } from 'react';
import { listen } from '@tauri-apps/api/event';
import type { FeedStore } from '../../stores/useFeedStore';
import type { RefreshStatus } from '../feed/types';
import { detectClaude, getAiSettings, getRefreshStatus, setAiSettings, type RefreshEvent } from './client';
import { currentPlatform, upgradedPreset } from './snippets';

export function toRefreshStatus(e: RefreshEvent): RefreshStatus {
  return { state: e.state, at: new Date(e.atMs).toISOString(), error: e.error };
}

/** Keep the feed's refresh status and config in step with Rust. No-op outside Tauri. */
export function useAiEvents(feed: FeedStore): void {
  useEffect(() => {
    if (!('__TAURI_INTERNALS__' in window)) return;
    let alive = true;
    void Promise.all([getAiSettings(), getRefreshStatus(), detectClaude()])
      .then(async ([loaded, last, claudePath]) => {
        // An older Claude Code preset lacks tools added since (e.g. ClickUp comments for mentions).
        const upgraded = upgradedPreset(loaded.refreshCommand, currentPlatform());
        const settings = upgraded ? await setAiSettings(upgraded, loaded.intervalMin) : loaded;
        if (!alive) return;
        feed.getState().setRefreshConfig(settings.refreshCommand, settings.intervalMin);
        feed.getState().setClaudePath(claudePath);
        if (last) feed.getState().setRefresh(toRefreshStatus(last));
      })
      .catch((e: unknown) => feed.getState().setRefresh({ state: 'error', at: new Date().toISOString(), error: e instanceof Error ? e.message : String(e) }));
    const unlisten = listen<RefreshEvent>('ai://refresh', ({ payload }) => {
      feed.getState().setRefresh(toRefreshStatus(payload));
      if (payload.state === 'ok') void feed.getState().load();
    });
    return () => {
      alive = false;
      void unlisten.then((f) => f());
    };
  }, [feed]);
}
