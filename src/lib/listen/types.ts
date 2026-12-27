/** Who said a line: the person's microphone, or what the computer played (the call). */
export type Source = 'mic' | 'system';

/** The speech model, downloaded at the app's first launch (meeting recording spec §3). */
export type ModelState =
  | { state: 'missing' }
  | { state: 'downloading'; progress: number }
  | { state: 'ready' }
  | { state: 'failed'; message: string }
  /** No build for this computer: nothing to download or retry. */
  | { state: 'unavailable' };

/** The summary model this computer runs (meeting recording spec §3): the larger one on a graphics chip. */
export interface SummaryEngine {
  name: string;
  /** Its download, in bytes. */
  bytes: number;
  /** About the most memory it holds while it writes, in bytes. */
  memory: number;
  /** Whether it runs on the graphics chip. */
  gpu: boolean;
  /** This computer's memory, in bytes (0 where it is not read). */
  ram: number;
  /** Why this model: a graphics chip with the memory for the larger one, no graphics chip, or too little memory. */
  reason: 'gpu' | 'no-gpu' | 'low-memory';
}

/**
 * The summary engine's download and the model it runs. While the larger model downloads where an
 * earlier version left the smaller one, the state is ready (the smaller one writes) and `upgrade`
 * tells how the larger one's download goes.
 */
export type SummaryModelState = ModelState & {
  engine?: SummaryEngine;
  upgrade?: ModelState & { name: string; bytes: number };
};

/** What macOS lets Annoto hear (settings spec §4); `none` where there is nothing to ask. */
export interface Permissions {
  mic: 'granted' | 'denied' | 'undetermined' | 'restricted' | 'none';
  call: 'askable' | 'unavailable' | 'none';
}

/** Call audio can't be queried on macOS: what Annoto knows of it — never asked, asked, heard, or silent again. */
export type CallAudio = 'never' | 'asked' | 'heard' | 'silent';

export type CheckSources = 'mic' | 'call' | 'both';

/** One line of a device check (Settings' Allow and Test), on the `listen-check` event. */
export type CheckLine =
  | { type: 'started'; mic: boolean; system: boolean }
  | { type: 'level'; mic: number; system: number }
  | { type: 'heard'; source: Source }
  | { type: 'checked'; mic: boolean; system: boolean }
  | { type: 'warning'; message: string }
  | { type: 'exited'; code: number | null };

/** One line from the recorder (meeting recording spec §3), plus `exited` and `model` from the app. */
export type ListenEvent =
  | { type: 'preparing' }
  /** `transcribing` is false when the model was not there yet: the transcript comes at the stop. */
  | { type: 'started'; mic: boolean; system: boolean; transcribing: boolean }
  /** A source's first real sound, once: a refused permission gives silence, not an error. */
  | { type: 'heard'; source: Source }
  | { type: 'warning'; message: string }
  /** How loud each side is, 0–1, about ten times a second. */
  | { type: 'level'; mic: number; system: number }
  /** `again`: a final line read once more, now that the language is known; it replaces the one of that side and time. */
  | { type: 'text'; source: Source; final: boolean; text: string; at: number; again?: boolean }
  /** `peaks`: how loud the audio is along its length, 0–1; not there when nothing was recorded. */
  | { type: 'stopped'; audio: string | null; seconds: number; transcribed: boolean; peaks?: number[] | null }
  | { type: 'error'; message: string }
  | { type: 'exited'; code: number | null }
  | ({ type: 'model' } & ModelState)
  | ({ type: 'summaryModel' } & SummaryModelState)
  /** The model for search by meaning (lib/meaning/client.ts). */
  | ({ type: 'meaningModel'; bytes: number; have: number } & ModelState);

/** A key moment of a meeting; `at` is "mm:ss" from the start of the recording. */
export interface Moment {
  at: string;
  title: string;
  line: string;
}

/** What the summary engine makes of one 5-minute part (spec §3). */
export interface SummaryPart {
  notes: string;
  moments: Moment[];
  /** The language the part was spoken in, for the whole summary to be in the meeting's; null when unclear. */
  language?: string | null;
}

/** The whole meeting's summary and key moments, merged from its parts. */
export interface Summary {
  summary: string;
  key_moments: Moment[];
}

/** A final line of the transcript; `at` is seconds from the start of the recording. */
export interface Line {
  source: Source;
  text: string;
  at: number;
}

export interface ListenClient {
  check(): Promise<{ supported: boolean; model: ModelState; summaryModel: SummaryModelState; permissions: Permissions }>;
  /** Opens `sources` for `seconds` without recording; its lines come through `onCheck`. */
  checkAudio(sources: CheckSources, seconds: number): Promise<void>;
  onCheck(cb: (line: CheckLine) => void): Promise<() => void>;
  /** Notes and moments of one part ("mm:ss You|Others: text" lines), made on this computer. */
  summaryPart(transcript: string): Promise<SummaryPart>;
  summaryWhole(parts: SummaryPart[]): Promise<Summary>;
  start(): Promise<void>;
  stop(): Promise<void>;
  /** Whether a recording is running (after a reload); with none, what earlier runs left is removed. */
  status(): Promise<{ running: boolean }>;
  /** The recording's audio as base64; rejects with "Too long" past the attachment limit. */
  audio(path: string): Promise<string>;
  onEvent(cb: (event: ListenEvent) => void): Promise<() => void>;
  /** Starts the model download again after a failure. */
  retryModel(): Promise<void>;
  /** Makes macOS forget the microphone answer for Annoto (one given to an older build sticks as "off"). */
  resetMic(): Promise<void>;
}
