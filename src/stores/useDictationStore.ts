import { createStore } from 'zustand/vanilla';
import type { DictationClient, DictationLine, DictationStyle } from '../lib/dictation/client';

/** A press shorter than this is a tap: listening goes on until the next press (hands-free). */
export const TAP_MS = 300;
/** A forgotten hands-free dictation stops here: the microphone is not left open. */
export const MAX_LISTEN_MS = 5 * 60_000;

const NO_TARGET = 'Put the cursor in a note or a text field to dictate.';
const SILENCE = 'Annoto heard only silence. Check that the microphone is allowed in Settings › Meeting recording.';
const NO_WORDS = 'No words came through. Try again a little closer to the microphone.';
const GONE = 'The text could not go where you dictated (closed, or no longer editable). Here it is to copy.';
const CRASHED = 'Dictation stopped unexpectedly.';
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const asHeard = (why: string) => `Put in as heard, not tidied: ${why}`;

/** Where the dictated text goes: a note's caret, a text field, the Inbox, another app. */
export interface DictationTarget {
  /** The text up to the caret when dictation began: sets the first letter's case. */
  before: string;
  /** The selected text. When there is some, what is said is an instruction to edit it (command mode). */
  selection: string;
  style?: DictationStyle;
  /** Said once the text went in somewhere not in view ("Added to the Inbox."). */
  doneNotice?: string;
  /** Another app: the pill shows in the floating panel over it, not in Annoto's window. */
  away?: boolean;
  /** Puts the text in, replacing the selection. False when the place can't take it any more;
   *  a notice when it went in with something to know (only copied, not typed). */
  insert(text: string): Inserted | Promise<Inserted>;
}

export type Inserted = boolean | { notice: string };

/** idle → starting (the microphone opens) → listening → writing (decoding, tidying) → idle. */
export type DictationPhase = 'idle' | 'starting' | 'listening' | 'writing';

export interface DictationState {
  phase: DictationPhase;
  /** A tap or a click started it: it listens until the next press, not until the keys are let go. */
  handsFree: boolean;
  /** What is said edits the selection instead of being typed (command mode). */
  editing: boolean;
  /** It goes to another app: the floating panel shows it (src/lib/dictation/anywhere.ts). */
  away: boolean;
  /** How loud the microphone is, 0–1, about ten times a second. */
  level: number;
  /** Why the last dictation went wrong; stays until dismissed or the next one. */
  error: string | null;
  /** Text that could not go in, shown to copy: what was said is never lost. */
  leftover: string | null;
  /** The text went in, with something worth knowing (put in as heard, added to the Inbox). */
  notice: string | null;
  /** Listens to the engine's lines. */
  init(): Promise<void>;
  /** The shortcut went down: starts a dictation into `target`, or ends a hands-free one. */
  press(target?: DictationTarget): void;
  /** The shortcut came up: a held dictation ends, a tap goes on hands-free. */
  release(): void;
  /** A click (the slash menu, the selection's microphone): starts hands-free, or ends the one listening. */
  toggle(target: DictationTarget): void;
  /** Esc: drops the dictation, keeping nothing. */
  cancel(): void;
  dismiss(): void;
  /** Typed rewrite of a selection (the selection bar): `text` changed as `instruction` says, by the writing model. */
  rewrite(text: string, instruction: string): Promise<string>;
}

export type DictationStore = ReturnType<typeof createDictationStore>;

/** What the pill shows: the state, or its copy sent to the floating panel over other apps. */
export type PillView = Pick<DictationState, 'phase' | 'handsFree' | 'editing' | 'level' | 'error' | 'notice' | 'leftover'>;

export const pillView = (s: PillView): PillView =>
  ({ phase: s.phase, handsFree: s.handsFree, editing: s.editing, level: s.level, error: s.error, notice: s.notice, leftover: s.leftover });

/** Names and terms to spell right: the person's dictionary, and names from the workspace. */
export interface Vocabulary {
  words: string[];
  names: string[];
}

export interface DictationDeps {
  now(): number;
  /** Calls `cb` after `ms`; returns how to call it off. */
  after(ms: number, cb: () => void): () => void;
  vocabulary(): Vocabulary;
}

const realDeps: DictationDeps = {
  now: () => Date.now(),
  after: (ms, cb) => { const t = setTimeout(cb, ms); return () => clearTimeout(t); },
  vocabulary: () => ({ words: [], names: [] }),
};

export function createDictationStore(client: DictationClient, overrides: Partial<DictationDeps> = {}) {
  const deps: DictationDeps = { ...realDeps, ...overrides };
  return createStore<DictationState>((set, get) => {
    /** The dictation whose lines count; null before `start` answers and once it is done. */
    let session: number | null = null;
    /** Lines that came before `start` answered with their number. */
    let early: DictationLine[] = [];
    let target: DictationTarget | undefined;
    let pressedAt = 0;
    let held = false;
    /** Let go before the microphone opened: stop as soon as it does. */
    let stopWanted = false;
    let heard = false;
    let words: string[] = [];
    /** What the engine said went wrong, for when it exits. */
    let failure: string | null = null;
    /** Bumped by each new dictation and each cancel: an answer from before it is ignored. */
    let epoch = 0;
    let stopTimer = () => {};

    const done = (rest: Partial<DictationState>) => {
      stopTimer();
      session = null;
      early = [];
      target = undefined;
      held = false;
      set({ phase: 'idle', handsFree: false, editing: false, level: 0, ...rest });
    };
    const said = () => words.join(' ').replace(/\s+/g, ' ').trim();

    /** Puts `text` in, or keeps it on screen when the place can't take it. */
    function deliver(text: string, notice: string | null, error: string | null = null): void {
      const into = target;
      const settle = (result: Inserted) => {
        if (result === false) done({ leftover: text, error: GONE, notice: null });
        else done({ notice: notice ?? (result === true ? null : result.notice) ?? into?.doneNotice ?? null, error });
      };
      const result = into ? into.insert(text) : false;
      if (!(result instanceof Promise)) {
        settle(result);
        return;
      }
      set({ phase: 'writing' });
      const mine = epoch;
      result.then((r) => { if (mine === epoch) settle(r); }, () => { if (mine === epoch) settle(false); });
    }

    function finishListening(): void {
      const { phase } = get();
      if (phase === 'starting') {
        stopWanted = true;
        return;
      }
      if (phase !== 'listening') return;
      stopTimer();
      set({ phase: 'writing', level: 0 });
      client.stop().catch((e: unknown) => {
        // The recorder could not be told: whatever came through still goes in.
        const text = said();
        if (text) deliver(text, null, message(e));
        else done({ error: message(e) });
      });
    }

    /** Command mode: the selection edited as said. On failure the selection stays as it was. */
    async function edited(selection: string, instruction: string, mine: number): Promise<void> {
      try {
        const text = (await client.edit(selection, instruction)).trim();
        if (mine === epoch) deliver(text || selection, null);
      } catch (e) {
        if (mine === epoch) done({ error: `The selection was not edited: ${message(e)}` });
      }
    }

    /** `stopped`: tidies what was said and puts it in; as heard when tidying fails. */
    async function written(): Promise<void> {
      session = null; // its `exited` that follows is expected
      const text = said();
      if (!text) {
        done({ error: heard ? NO_WORDS : SILENCE });
        return;
      }
      const mine = epoch;
      const into = target;
      if (into?.selection) return edited(into.selection, text, mine);
      const { words: dictionary, names } = deps.vocabulary();
      const context = { before: into?.before ?? '', words: dictionary, names, style: into?.style ?? 'notes' } as const;
      const result = await client.tidy(text, context).catch((e: unknown) => ({ text, note: message(e) }));
      if (mine === epoch) deliver(result.text.trim() || text, result.note ? asHeard(result.note) : null);
    }

    function onLine(line: DictationLine): void {
      if (session === null && get().phase === 'starting') {
        early = [...early, line];
        return;
      }
      if (line.session !== session) return;
      switch (line.type) {
        case 'started':
          if (get().phase !== 'starting') return;
          set({ phase: 'listening' });
          stopTimer = deps.after(MAX_LISTEN_MS, finishListening);
          if (stopWanted) finishListening();
          return;
        case 'heard':
          heard = true;
          return;
        case 'level':
          if (get().phase === 'listening') set({ level: line.mic });
          return;
        case 'text':
          if (line.final && line.text.trim()) words = [...words, line.text.trim()];
          return;
        case 'warning':
        case 'error':
          failure = line.message;
          return;
        case 'stopped':
          void written();
          return;
        case 'exited': {
          // Before `stopped`: it crashed or refused. What came through still goes in (not as an edit).
          const text = said();
          const why = failure ?? CRASHED;
          if (text && !target?.selection) deliver(text, null, why);
          else done({ error: why });
        }
      }
    }

    function begin(into: DictationTarget, handsFree: boolean): void {
      epoch += 1;
      const mine = epoch;
      target = into;
      held = !handsFree;
      stopWanted = false;
      heard = false;
      words = [];
      failure = null;
      early = [];
      pressedAt = deps.now();
      set({ phase: 'starting', handsFree, editing: into.selection !== '', away: into.away === true, level: 0, error: null, leftover: null, notice: null });
      client.start().then(
        (id) => {
          if (mine !== epoch) {
            // Cancelled while it started: end it too.
            void client.cancel().catch(() => {});
            return;
          }
          session = id;
          const waiting = early;
          early = [];
          waiting.forEach(onLine);
        },
        (e: unknown) => {
          if (mine === epoch) done({ error: message(e) });
        },
      );
    }

    return {
      phase: 'idle',
      handsFree: false,
      editing: false,
      away: false,
      level: 0,
      error: null,
      leftover: null,
      notice: null,

      async init() {
        await client.onLine(onLine);
      },

      press(into) {
        const { phase, handsFree } = get();
        if (phase === 'listening' && handsFree) {
          finishListening();
          return;
        }
        if (phase !== 'idle') return;
        if (!into) {
          set({ error: NO_TARGET, leftover: null, notice: null });
          return;
        }
        begin(into, false);
      },

      release() {
        if (!held) return;
        held = false;
        const { phase } = get();
        if (phase !== 'starting' && phase !== 'listening') return;
        if (deps.now() - pressedAt < TAP_MS) set({ handsFree: true });
        else finishListening();
      },

      toggle(into) {
        const { phase } = get();
        if (phase === 'idle') begin(into, true);
        else if (phase === 'starting' || phase === 'listening') finishListening();
      },

      cancel() {
        if (get().phase === 'idle') return;
        epoch += 1;
        done({});
        client.cancel().catch((e: unknown) => set({ error: message(e) }));
      },

      dismiss() {
        set({ error: null, leftover: null, notice: null });
      },

      rewrite(text, instruction) {
        return client.edit(text, instruction);
      },
    };
  });
}
