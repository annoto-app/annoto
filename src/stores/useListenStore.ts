import { createStore } from 'zustand/vanilla';
import type { ProseMirrorJSON } from '../types/domain';
import type { CallAudio, CheckLine, CheckSources, Line, ListenClient, ListenEvent, ModelState, Permissions, Source, Summary, SummaryModelState, SummaryPart } from '../lib/listen/types';
import { isBackchannel, partText, recordingBlock } from '../lib/listen/transcript';
import { MAX_ATTACHMENT_BYTES } from '../lib/media/media';

const PENDING_KEY = 'annoto.listen.pending';
/** The viewer folded the live transcript's column. */
const RAIL_KEY = 'annoto.listen.railHidden';
/** What is known of call audio on this computer (settings spec §4). */
const CALL_AUDIO_KEY = 'annoto.listen.callAudio';
const UNKNOWN: Permissions = { mic: 'none', call: 'none' };
/** Bars in the capsule's waveform: the last this many levels. */
export const HISTORY = 48;
/** Past the meeting's end, this long with nothing said stops the recording (spec §4.2). */
const QUIET_MS = 3 * 60_000;

const NO_CALL = "Annoto can't hear the call — only your microphone is recorded.";
const NO_MIC = "Annoto can't hear your microphone — only the call is recorded.";
const TOO_LONG = 'The audio was too long to attach.';
/** The line in place of a transcript the recorder could not make, by where the model stood. */
const noTranscript = (model: ModelState): string =>
  model.state === 'failed' ? "No transcript — the speech model couldn't be downloaded."
    : model.state === 'ready' ? "No transcript — the speech model couldn't be loaded."
      : 'No transcript — the speech model was still downloading.';
const NO_CALL_YET = 'No sound from the call yet — if the others are talking: on a Mac, allow Annoto in System Settings → Privacy & Security → Screen & System Audio Recording; elsewhere, check the call plays on the default speakers.';
const CRASHED = 'The recording stopped unexpectedly — what was heard is in the note.';
const notWritten = (why: string) => `Couldn't write the transcript into the note (${why}). Annoto will try again next time it starts.`;
/** Silence from the call this long, while you talk, is worth a word (a refused permission gives silence). */
const SILENT_CALL_MS = 30_000;
/** A part of the summary: this many seconds of the meeting, summarized while it runs (spec §3). */
const PART_S = 300;

export interface ListenDeps {
  /** Appends blocks at the end of the note (through its open editor when there is one). */
  appendToNote(noteId: string, blocks: ProseMirrorJSON[]): Promise<void>;
  /** Saves base64 audio as an attachment; returns its id. */
  saveAudio(base64: string, name: string): Promise<string>;
  /** Deletes saved audio that no note uses: its note was deleted while it recorded. */
  dropAudio?(attachmentId: string): Promise<void>;
  /** Puts a recording's summary on its block in the note. */
  setRecordingSummary(noteId: string, recordingId: string, summary: Summary): Promise<void>;
  now(): Date;
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  /** Calls back when the window is back in front: System Settings may have changed a permission. */
  onFocus?(cb: () => void): void;
}

export interface ListenState {
  supported: boolean;
  /** The speech model's download; recording works before it is there. */
  model: ModelState;
  /** The summary engine's download, after the speech model's, and the model it runs. */
  summaryModel: SummaryModelState;
  /** The recording whose summary is being made now. */
  summarizing: RecordingRef | null;
  /** Why the last summary could not be made, for its block's **Try again**. */
  summaryError: (RecordingRef & { message: string }) | null;
  /** The microphone's permission and whether call audio can be asked (macOS). */
  permissions: Permissions;
  callAudio: CallAudio;
  /** A device check from Settings (Allow, Test), while it runs and after. */
  check: CheckRun | null;
  status: 'idle' | 'preparing' | 'recording' | 'stopping';
  noteId: string | null;
  noteTitle: string | null;
  startedAt: string | null;
  endsAt: string | null;
  /** Final lines, in the order heard. */
  lines: Line[];
  /** The line each source is saying now, until it is final. */
  live: Partial<Record<Source, string>>;
  warning: string | null;
  /** Recording without the model: the transcript is made at the stop, if it has arrived by then. */
  deferred: boolean;
  /** The louder side's last levels, 0–1, oldest first: the capsule's waveform (spec §4.2). */
  history: number[];
  /** The live transcript's column is folded; the capsule's Transcript opens it again. */
  railHidden: boolean;
  /** The last recording written into its note, until the next one or a dismiss. */
  finished: Finished | null;
  error: string | null;
  /** Checks the recorder, listens to it, and writes a recording a quit left behind. */
  init(): Promise<void>;
  start(noteId: string, noteTitle: string, opts?: { endsAt?: string }): Promise<void>;
  stop(): Promise<void>;
  /** **Try again** after a failed model download. */
  retryModel(): Promise<void>;
  /** **Ask again**: macOS forgets its microphone answer for Annoto, then a short check asks anew. */
  askMicAgain(): Promise<void>;
  /** Makes (or makes again) a recording's summary from its lines. */
  summarize(noteId: string, recordingId: string, lines: Line[]): Promise<void>;
  dismissFinished(): void;
  setRailHidden(hidden: boolean): void;
  /** Reads the permissions again (Settings, after System Settings). */
  recheck(): Promise<void>;
  setCallAudio(c: CallAudio): void;
  /** Opens `sources` for `seconds` without recording (not while recording). */
  runCheck(sources: CheckSources, seconds: number): Promise<void>;
  /** Called every 30 s: the auto-stop rule. */
  tick(): void;
}

export type ListenStore = ReturnType<typeof createListenStore>;

export interface RecordingRef {
  noteId: string;
  recordingId: string;
}

/** A device check: how loud each side is now, what was heard, whether it is over. */
export interface CheckRun {
  sources: CheckSources;
  mic: number;
  system: number;
  heardMic: boolean;
  heardSystem: boolean;
  /** The devices are open: the seconds count from here. */
  opened: boolean;
  done: boolean;
  error: string | null;
}

/** One recording's parts of the summary, made one after the other while it runs. */
interface Session {
  parts: SummaryPart[];
  /** Where the next part starts, in seconds. */
  partStart: number;
  /** How many lines, in the order they arrived, the parts so far hold. */
  taken: number;
  /** The parts asked for so far, in order. */
  chain: Promise<void>;
  failed: boolean;
}

const newSession = (): Session => ({ parts: [], partStart: 0, taken: 0, chain: Promise.resolve(), failed: false });

/** What a finished recording left in its note: its transcript, only its recording, or nothing. */
export interface Finished {
  noteId: string;
  seconds: number;
  kind: 'transcript' | 'recording' | 'nothing';
}

interface Pending { noteId: string; noteTitle: string; startedAt: string; endsAt?: string | null; lines: Line[] }

type Recording = Pick<ListenState, 'status' | 'noteId' | 'noteTitle' | 'startedAt' | 'endsAt' | 'lines' | 'live' | 'warning' | 'deferred' | 'history'>;
const IDLE: Recording = { status: 'idle', noteId: null, noteTitle: null, startedAt: null, endsAt: null, lines: [], live: {}, warning: null, deferred: false, history: [] };
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Something recording needs is missing and the person can do something about it (settings spec §5):
 * a model still coming or failed, the microphone not allowed, call audio never asked.
 */
export function needsSetup(s: Pick<ListenState, 'supported' | 'model' | 'summaryModel' | 'permissions' | 'callAudio'>): boolean {
  if (!s.supported) return false;
  const coming = (m: ModelState) => m.state !== 'ready' && m.state !== 'unavailable';
  const mic = s.permissions.mic === 'undetermined' || s.permissions.mic === 'denied';
  return coming(s.model) || coming(s.summaryModel) || mic || (s.permissions.call === 'askable' && s.callAudio === 'never');
}

/** The one recording at a time (meeting recording spec §4): its live transcript, kept through a crash. */
export function createListenStore(client: ListenClient, deps: ListenDeps) {
  return createStore<ListenState>((set, get) => {
    /** When something was last said (or the recording began): the auto-stop clock. */
    let lastHeard = 0;
    /** `stopped` arrived and the note is being written: the exit that follows is not a crash. */
    let finishing = false;
    /** When the helper said it started, and whether the call has made any sound since. */
    let listeningSince = 0;
    let heardCall = false;
    /** A `model` / `summaryModel` event came: it is newer than what the first check said. */
    let modelSeen = false;
    let summaryModelSeen = false;
    let session = newSession();
    const summaryReady = () => get().summaryModel.state === 'ready';
    const storedCallAudio = (): CallAudio => {
      const v = deps.storage?.getItem(CALL_AUDIO_KEY);
      return v === 'asked' || v === 'heard' || v === 'silent' ? v : 'never';
    };
    /** A line of the device check from Settings. */
    function onCheckLine(line: CheckLine): void {
      const run = get().check;
      if (!run) return;
      switch (line.type) {
        case 'started':
          set({ check: { ...run, opened: true } });
          return;
        case 'level':
          set({ check: { ...run, mic: line.mic, system: line.system } });
          return;
        case 'heard':
          if (line.source === 'system') callAudio('heard');
          set({ check: { ...run, ...(line.source === 'system' ? { heardSystem: true } : { heardMic: true }) } });
          return;
        case 'checked':
          if (line.system) callAudio('heard');
          set({ check: { ...run, mic: 0, system: 0, heardMic: line.mic, heardSystem: line.system, done: true } });
          // An Allow may have just answered macOS's question about the microphone.
          if (run.sources !== 'call') void get().recheck().catch(() => {});
          return;
        case 'exited':
          if (!run.done) set({ check: { ...run, done: true } });
          return;
        default:
          return;
      }
    }

    function callAudio(c: CallAudio): void {
      set({ callAudio: c });
      deps.storage?.setItem(CALL_AUDIO_KEY, c);
    }

    /** Queues one part's summary after the ones before it. */
    function queuePart(s: Session, lines: Line[]): void {
      if (lines.length === 0) return;
      const text = partText(lines);
      s.chain = s.chain.then(async () => {
        // Every part is made again at the stop: one more now would be thrown away.
        if (s.failed) return;
        try {
          s.parts = [...s.parts, await client.summaryPart(text)];
        } catch {
          s.failed = true;
        }
      });
    }

    /**
     * A line from past the next 5-minute mark closes a part: everything that arrived before it.
     * By arrival, not by time — a long line that began before the mark ends after a short one past it.
     */
    function cutParts(at: number, kept: boolean): void {
      if (!summaryReady() || at < session.partStart + PART_S) return;
      const lines = get().lines;
      const upTo = kept ? lines.length - 1 : lines.length;
      queuePart(session, lines.slice(session.taken, upTo));
      session.taken = upTo;
      while (at >= session.partStart + PART_S) session.partStart += PART_S;
    }

    /** A line read again takes the place of the first; when that was not kept it comes in at its time, and it goes when nothing is left. */
    function correct(line: Line): void {
      const { lines } = get();
      const kept = !!line.text && !isBackchannel(line.text);
      const first = lines.findIndex((l) => l.source === line.source && l.at === line.at);
      if (first < 0 && !kept) return;
      const later = lines.findIndex((l) => l.at > line.at);
      const i = first >= 0 ? first : later >= 0 ? later : lines.length;
      // ponytail: every part is made again at the stop; lines are read again in the first minutes, seldom after.
      if (i < session.taken) session.failed = true;
      set({ lines: [...lines.slice(0, i), ...(kept ? [line] : []), ...lines.slice(first >= 0 ? i + 1 : i)] });
      keep();
    }

    /** All the parts of a finished recording, one after the other. */
    async function partsOf(lines: Line[]): Promise<SummaryPart[]> {
      const parts: SummaryPart[] = [];
      for (let from = 0; lines.some((l) => l.at >= from); from += PART_S) {
        const part = lines.filter((l) => l.at >= from && l.at < from + PART_S);
        if (part.length) parts.push(await client.summaryPart(partText(part)));
      }
      return parts;
    }

    /** The merge, then the summary on the block; the parts come from `make`. */
    async function summarizeWith(ref: RecordingRef, make: () => Promise<SummaryPart[]>): Promise<void> {
      set({ summarizing: ref, summaryError: null });
      try {
        const summary = await client.summaryWhole(await make());
        await deps.setRecordingSummary(ref.noteId, ref.recordingId, summary);
        set({ summarizing: null });
      } catch (e) {
        set({ summarizing: null, summaryError: { ...ref, message: message(e) } });
      }
    }

    /** At the stop: wait for the part in flight, summarize the rest, merge. */
    function summarizeAfter(s: Session, ref: RecordingRef, lines: Line[]): Promise<void> {
      return summarizeWith(ref, async () => {
        await s.chain;
        if (s.failed) return partsOf(lines);
        const rest = lines.slice(s.taken);
        return rest.length ? [...s.parts, await client.summaryPart(partText(rest))] : s.parts;
      });
    }

    const keep = () => {
      const { noteId, noteTitle, startedAt, endsAt, lines } = get();
      if (noteId && noteTitle !== null && startedAt) deps.storage?.setItem(PENDING_KEY, JSON.stringify({ noteId, noteTitle, startedAt, endsAt, lines } satisfies Pending));
    };

    /** Writes the recording block into the note, once; its id, or null when there was nothing to keep. */
    async function write(pending: Pending, audio: string | null, seconds: number, missing: string | null = null, peaks: number[] | null = null): Promise<string | null> {
      const notices: string[] = [];
      let attachmentId: string | null = null;
      if (audio) {
        try {
          const base64 = await client.audio(audio);
          if ((base64.length * 3) / 4 > MAX_ATTACHMENT_BYTES) throw new Error('Too long');
          attachmentId = await deps.saveAudio(base64, `${pending.noteTitle || 'Meeting'}.webm`);
        } catch (e) {
          notices.push(message(e) === 'Too long' ? TOO_LONG : `The audio couldn't be attached: ${message(e)}`);
        }
      }
      if (missing && pending.lines.length === 0) notices.push(missing);
      let recordingId: string | null = null;
      if (attachmentId || notices.length || pending.lines.length) {
        recordingId = crypto.randomUUID();
        const block = recordingBlock({ recordingId, attachmentId, duration: seconds, peaks, startedAt: pending.startedAt, lines: pending.lines, notices });
        try {
          await deps.appendToNote(pending.noteId, [block]);
        } catch (e) {
          // The retry at the next start writes the transcript only: the audio would stay in no note.
          if (attachmentId) await deps.dropAudio?.(attachmentId).catch((err: unknown) => console.warn('[annoto] could not delete the unused recording audio:', err));
          throw e;
        }
      }
      deps.storage?.removeItem(PENDING_KEY);
      return recordingId;
    }

    /** Writes the recording into its note and goes idle; `note` is what to tell the person after. */
    async function finish(audio: string | null, seconds: number, note: string | null = null, transcribed = true, peaks: number[] | null = null): Promise<void> {
      const { noteId, noteTitle, startedAt, lines } = get();
      let error = note;
      let finished: Finished | null = null;
      let recordingId: string | null = null;
      const s = session;
      try {
        if (noteId && startedAt) {
          recordingId = await write({ noteId, noteTitle: noteTitle ?? '', startedAt, lines }, audio, seconds, transcribed ? null : noTranscript(get().model), peaks);
          // A crash keeps what was heard, but is not announced as done. No audio length: the clock's.
          const ran = seconds > 0 ? seconds : Math.round((deps.now().getTime() - Date.parse(startedAt)) / 1000);
          if (!note) finished = { noteId, seconds: ran, kind: lines.length > 0 ? 'transcript' : recordingId ? 'recording' : 'nothing' };
        }
      } catch (e) {
        // The pending copy stays: the next launch tries again.
        error = notWritten(message(e));
      } finally {
        finishing = false;
        set({ ...IDLE, error, finished });
      }
      // The summary comes after the transcript is safe in the note (a crash's is made by Summarize).
      if (noteId && recordingId && !note && lines.length > 0 && summaryReady()) void summarizeAfter(s, { noteId, recordingId }, lines);
    }

    function onEvent(e: ListenEvent): void {
      switch (e.type) {
        case 'preparing':
          set({ status: 'preparing' });
          return;
        case 'started':
          // `heard` can come first (the call worker starts before this line): `start` reset it.
          listeningSince = deps.now().getTime();
          set({ status: 'recording', warning: !e.system ? NO_CALL : !e.mic ? NO_MIC : null, deferred: !e.transcribing });
          return;
        case 'heard':
          if (e.source !== 'system') return;
          heardCall = true;
          callAudio('heard');
          if (get().warning === NO_CALL_YET) set({ warning: null });
          return;
        case 'warning':
          set({ warning: e.message });
          return;
        case 'level':
          if (get().status === 'recording') set((s) => ({ history: [...s.history, Math.max(e.mic, e.system)].slice(-HISTORY) }));
          return;
        case 'text': {
          if (!e.final) {
            set((s) => ({ live: { ...s.live, [e.source]: e.text } }));
            return;
          }
          if (e.again) {
            correct({ source: e.source, text: e.text, at: e.at });
            return;
          }
          lastHeard = deps.now().getTime();
          const kept = !!e.text && !isBackchannel(e.text);
          set((s) => ({ lines: kept ? [...s.lines, { source: e.source, text: e.text, at: e.at }] : s.lines, live: { ...s.live, [e.source]: undefined } }));
          keep();
          cutParts(e.at, kept);
          return;
        }
        case 'stopped':
          finishing = true;
          set({ status: 'stopping' });
          void finish(e.audio, e.seconds, null, e.transcribed, e.peaks ?? null);
          return;
        case 'error':
          set({ error: e.message });
          return;
        case 'exited':
          // An exit with no `stopped` before it: the helper crashed — keep what was heard.
          if (!finishing && get().status !== 'idle') void finish(null, 0, CRASHED);
          return;
        case 'model': {
          modelSeen = true;
          const { type: _, ...model } = e;
          set({ model });
          return;
        }
        case 'summaryModel': {
          summaryModelSeen = true;
          const { type: _, ...summaryModel } = e;
          set({ summaryModel });
          return;
        }
      }
    }

    return {
      supported: false,
      model: { state: 'missing' },
      summaryModel: { state: 'missing' },
      summarizing: null,
      summaryError: null,
      ...IDLE,
      railHidden: deps.storage?.getItem(RAIL_KEY) === '1',
      permissions: UNKNOWN,
      callAudio: storedCallAudio(),
      check: null,
      finished: null,
      error: null,

      async init() {
        // Listen first: a download finishing during the check must not be missed.
        await client.onEvent(onEvent);
        await client.onCheck(onCheckLine);
        deps.onFocus?.(() => void get().recheck().catch(() => {}));
        const missing: ModelState = { state: 'missing' };
        const { supported, model, summaryModel, permissions } = await client.check().catch(() => ({ supported: false, model: missing, summaryModel: missing, permissions: UNKNOWN }));
        set({ supported, permissions: permissions ?? UNKNOWN, ...(modelSeen ? {} : { model }), ...(summaryModelSeen ? {} : { summaryModel: summaryModel ?? missing }) });
        const left = deps.storage?.getItem(PENDING_KEY);
        const { running } = await client.status().catch(() => ({ running: false }));
        if (running) {
          // A reload while recording: take the recording back, so it stays visible and can be stopped.
          if (!left) {
            void client.stop();
            return;
          }
          const pending = JSON.parse(left) as Pending;
          lastHeard = listeningSince = deps.now().getTime();
          heardCall = true;
          set({ ...IDLE, status: 'recording', noteId: pending.noteId, noteTitle: pending.noteTitle, startedAt: pending.startedAt, endsAt: pending.endsAt ?? null, lines: pending.lines });
          return;
        }
        if (!left) return;
        try {
          await write(JSON.parse(left) as Pending, null, 0);
        } catch (e) {
          set({ error: notWritten(message(e)) });
        }
      },

      async start(noteId, noteTitle, opts = {}) {
        if (!get().supported || get().status !== 'idle') return;
        const now = deps.now();
        lastHeard = now.getTime();
        heardCall = false;
        session = newSession();
        // A recording opens the call audio: macOS has asked by now.
        if (get().callAudio === 'never') callAudio('asked');
        set({ ...IDLE, status: 'preparing', noteId, noteTitle, startedAt: now.toISOString(), endsAt: opts.endsAt ?? null, error: null, finished: null });
        keep();
        try {
          await client.start();
        } catch (e) {
          deps.storage?.removeItem(PENDING_KEY);
          set({ ...IDLE, error: message(e) });
        }
      },

      async stop() {
        const { status } = get();
        if (status !== 'recording' && status !== 'preparing') return;
        set({ status: 'stopping' });
        try {
          await client.stop();
        } catch (e) {
          set({ error: message(e) });
        }
      },

      async summarize(noteId, recordingId, lines) {
        await summarizeWith({ noteId, recordingId }, () => partsOf(lines));
      },

      dismissFinished() {
        set({ finished: null });
      },

      async recheck() {
        const { permissions } = await client.check();
        set({ permissions: permissions ?? UNKNOWN });
      },

      setCallAudio(c) {
        callAudio(c);
      },

      async runCheck(sources, seconds) {
        const running = get().check;
        if (get().status !== 'idle' || (running && !running.done)) return;
        set({ check: { sources, mic: 0, system: 0, heardMic: false, heardSystem: false, opened: false, done: false, error: null } });
        // Opening the call audio is what makes macOS ask.
        if (sources !== 'mic' && get().callAudio === 'never') callAudio('asked');
        try {
          await client.checkAudio(sources, seconds);
        } catch (e) {
          const now = get().check;
          if (now) set({ check: { ...now, done: true, error: message(e) } });
        }
      },

      setRailHidden(railHidden) {
        set({ railHidden });
        if (railHidden) deps.storage?.setItem(RAIL_KEY, '1');
        else deps.storage?.removeItem(RAIL_KEY);
      },

      async askMicAgain() {
        await client.resetMic();
        await get().recheck();
        await get().runCheck('mic', 1);
      },

      async retryModel() {
        // One download fetches what is missing of both: only what is missing shows as coming.
        const coming: ModelState = { state: 'downloading', progress: 0 };
        const { model, summaryModel } = get();
        const { upgrade } = summaryModel;
        // A failed larger model is tried again while the smaller one writes on.
        const summary = summaryModel.state !== 'ready' ? { ...coming, engine: summaryModel.engine } : upgrade ? { ...summaryModel, upgrade: { ...coming, name: upgrade.name, bytes: upgrade.bytes } } : summaryModel;
        set({ ...(model.state === 'ready' ? {} : { model: coming }), summaryModel: summary });
        await client.retryModel().catch((e: unknown) => set({ model: { state: 'failed', message: message(e) } }));
      },

      tick() {
        const { status, endsAt, lines, warning, deferred } = get();
        if (status !== 'recording') return;
        const now = deps.now().getTime();
        if (!heardCall && !warning && now - listeningSince > SILENT_CALL_MS && lines.some((l) => l.source === 'mic')) {
          set({ warning: NO_CALL_YET });
          callAudio('silent');
        }
        // Without the model nothing says whether people still talk: no auto-stop, the person stops it.
        if (endsAt && !deferred && now > Date.parse(endsAt) && now - lastHeard > QUIET_MS) void get().stop();
      },
    };
  });
}
