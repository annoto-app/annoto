import { isTauri } from '@tauri-apps/api/core';
import { useListenSelector } from '../stores/ListenContext';

/** Whether this computer can run the writing model (Rewrite, Ask your notes): the desktop app, where
 *  the model has a build. Ready or not: what isn't downloaded yet says so where it is used. */
export function useWritingModel(): boolean {
  const state = useListenSelector((s) => s.summaryModel.state);
  return isTauri() && state !== 'unavailable';
}
