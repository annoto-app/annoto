import { invoke } from '@tauri-apps/api/core';

/*
 * The writing model on this computer (src-tauri/src/listen/ask.rs) answers a question from the texts it is given. The
 * Weekly review's recap asks it (lib/review/recap.ts).
 */

/** The model's answer; `sources` index the notes it was given. */
export interface ModelAnswer {
  text: string;
  sources: number[];
}

export interface AskClient {
  ask(question: string, notes: { title: string; text: string }[], today: string): Promise<ModelAnswer>;
}

export const tauriAskClient: AskClient = {
  ask: (question, notes, today) => invoke<ModelAnswer>('notes_ask', { question, notes, today }),
};
