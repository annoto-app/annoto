import { isTauri } from '@tauri-apps/api/core';
import { useListenSelector } from '../stores/ListenContext';
import type { ModelState } from '../lib/listen/types';

/** Whether this computer can run the writing model (Rewrite, the week's recap): the desktop app, where
 *  the model has a build. Ready or not: what isn't downloaded yet says so where it is used. */
export function useWritingModel(): boolean {
  const state = useListenSelector((s) => s.summaryModel.state);
  return isTauri() && state !== 'unavailable';
}

/** Why the writing model can't do it yet, or null when it is ready. `subject` names what needs it: "Rewriting". */
export function writingModelNotReady(model: ModelState, subject: string): string | null {
  if (model.state === 'ready') return null;
  if (model.state === 'downloading') return `The writing model is downloading (${Math.floor(model.progress * 100)}%).`;
  return `${subject} needs the writing model. It comes with meeting recording: Settings › Meeting recording.`;
}
