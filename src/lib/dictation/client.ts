import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

/** One line of a dictation (src-tauri/src/listen/dictate.rs), tagged with the dictation it belongs to. */
export type DictationLine = { session: number } & (
  | { type: 'started' }
  | { type: 'heard'; source: 'mic' }
  | { type: 'level'; mic: number }
  | { type: 'text'; final: boolean; text: string }
  | { type: 'warning'; message: string }
  | { type: 'error'; message: string }
  | { type: 'stopped'; seconds: number }
  | { type: 'exited'; code: number | null }
);

/** How the text is written: as notes (Annoto), a chat message, or an email (src-tauri/src/listen/tidy.rs). */
export type DictationStyle = 'notes' | 'message' | 'email';

/** Where the text goes, for the writing pass (src-tauri/src/listen/tidy.rs `TidyContext`). */
export interface TidyContext {
  /** The text up to the caret: only sets the first letter's case. */
  before: string;
  /** The person's dictionary, spelled as written. */
  words: string[];
  /** Names from the workspace: a misheard one is spelled as its title. */
  names: string[];
  style: DictationStyle;
}

/** The text to put in; `note` says why it was not cleaned up when it wasn't. */
export interface Tidied {
  text: string;
  note: string | null;
}

export interface DictationClient {
  /** Starts listening; resolves with the number its lines carry. */
  start(): Promise<number>;
  /** Stops listening: what was said is decoded, then `stopped` comes. */
  stop(): Promise<void>;
  /** Ends it at once, keeping nothing. */
  cancel(): Promise<void>;
  /** The text without fillers and false starts, with punctuation, lists as "- " lines, names as listed. */
  tidy(text: string, context: TidyContext): Promise<Tidied>;
  /** Command mode: `text` edited as the spoken `instruction` says. */
  edit(text: string, instruction: string): Promise<string>;
  onLine(cb: (line: DictationLine) => void): Promise<() => void>;
}

/** Dictation through the desktop app's Rust side: the speech model and the summary engine, on this computer. */
export const tauriDictationClient: DictationClient = {
  start: () => invoke('dictation_start'),
  stop: () => invoke('dictation_stop'),
  cancel: () => invoke('dictation_cancel'),
  tidy: (text, context) => invoke('dictation_tidy', { text, context }),
  edit: (text, instruction) => invoke('dictation_edit', { text, instruction }),
  onLine: (cb) => listen<DictationLine>('dictation', (e) => cb(e.payload)),
};

// ponytail: the speech model lives in the desktop app; the web build would need its own engine.
const desktopOnly = (): Promise<never> => Promise.reject(new Error('Dictation works in the desktop app.'));

/** The web build: no Tauri call is ever made. */
export const webDictationClient: DictationClient = {
  start: desktopOnly,
  stop: async () => {},
  cancel: async () => {},
  tidy: desktopOnly,
  edit: desktopOnly,
  onLine: async () => () => {},
};
