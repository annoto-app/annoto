import { isTauri } from '@tauri-apps/api/core';
import { useListenSelector } from '../stores/ListenContext';

/** Rewrite runs on the desktop app's writing model; where it can never run, the bar doesn't offer it. */
export function useCanRewrite(): boolean {
  const state = useListenSelector((s) => s.summaryModel.state);
  return isTauri() && state !== 'unavailable';
}
