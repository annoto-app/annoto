import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { ListenEvent, ModelState } from '../listen/types';

/** The model's download: `bytes` in all, `have` already here (a stopped download goes on from there). */
export type MeaningModel = ModelState & { bytes: number; have: number };

/** A note near a question: how near (1 the same, 0 unrelated), and its nearest pieces (notePieces' order). */
export interface Near {
  objectId: string;
  score: number;
  pieces: number[];
}

export interface MeaningClient {
  model(): Promise<MeaningModel>;
  onModel(cb: (model: MeaningModel) => void): Promise<() => void>;
  download(): Promise<void>;
  /** Stops the download and keeps what came. */
  stop(): Promise<void>;
  /** Deletes the model from the disk. */
  remove(): Promise<void>;
  /** Vectors as hex. Rejects with "busy" while a recording, a dictation or the writing model needs the computer. */
  embed(pieces: { title: string; text: string }[], gist: string | null): Promise<{ pieces: string; gist: string }>;
  search(question: string, limit: number): Promise<Near[]>;
  /** The notes most like one, from the index alone. */
  alike(objectId: string, limit: number): Promise<Near[]>;
}

/** Search by meaning through the desktop app's Rust side (src-tauri/src/listen/meaning.rs). */
export const tauriMeaningClient: MeaningClient = {
  model: () => invoke('meaning_model'),
  onModel: (cb) => listen<ListenEvent>('listen', ({ payload }) => { if (payload.type === 'meaningModel') cb(payload); }),
  download: () => invoke('meaning_download'),
  stop: () => invoke('meaning_stop'),
  remove: () => invoke('meaning_remove'),
  embed: (pieces, gist) => invoke('meaning_embed', { pieces, gist }),
  search: (question, limit) => invoke('meaning_search', { question, limit }),
  alike: (objectId, limit) => invoke('meaning_alike', { objectId, limit }),
};
