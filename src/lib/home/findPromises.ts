import { invoke } from '@tauri-apps/api/core';
import type { Summary } from '../listen/types';
import type { FoundPromise, PromiseNote } from './promises';

/** Promises in `text`, by the writing model on this computer (notes_promises, src-tauri/src/listen/promises.rs). */
export async function findPromises(text: string, note: PromiseNote): Promise<FoundPromise[]> {
  const found = await invoke<FoundPromise[] | null>('notes_promises', { text, context: { title: note.title, day: note.day, people: note.people } });
  return Array.isArray(found) ? found : [];
}

/** A meeting's summary and key moments, the text its promises are looked for in. */
export function summaryText(summary: Summary): string {
  return [summary.summary, ...summary.key_moments.map((m) => `${m.title}: ${m.line}`)].map((l) => l.trim()).filter(Boolean).join('\n');
}

export interface AfterSummaryDeps {
  note(noteId: string): PromiseNote | null;
  find(text: string, note: PromiseNote): Promise<FoundPromise[]>;
  propose(note: PromiseNote, found: FoundPromise[]): Promise<void>;
}

/**
 * Right after a meeting's summary is in its note, while the model is still loaded: what was promised in it goes
 * to the Home. Nothing to show when it fails (the engine busy, the note gone): the summary is what was asked for.
 */
export async function promisesAfterSummary(deps: AfterSummaryDeps, noteId: string, summary: Summary): Promise<void> {
  const note = deps.note(noteId);
  const text = summaryText(summary);
  if (!note || !text) return;
  try {
    await deps.propose(note, await deps.find(text, note));
  } catch (e) {
    console.warn('[annoto] looking for promises in the meeting failed:', e);
  }
}
