import { describe, it, expect, vi } from 'vitest';
import type { DictationClient, DictationLine, Tidied, TidyContext } from '../lib/dictation/client';
import { createDictationStore, MAX_LISTEN_MS, TAP_MS, type DictationTarget } from './useDictationStore';

type Line = DictationLine extends infer L ? (L extends unknown ? Omit<L, 'session'> : never) : never;
const flush = () => new Promise((r) => setTimeout(r, 0));

/** A client the test drives: `emit` plays an engine line of the current (or a given) dictation. */
function setup(opts: { tidy?: (text: string, context: TidyContext) => Promise<Tidied>; edit?: (text: string, instruction: string) => Promise<string>; start?: () => Promise<number> } = {}) {
  let listener: ((l: DictationLine) => void) | null = null;
  let next = 0;
  const client = {
    start: vi.fn(opts.start ?? (async () => ++next)),
    stop: vi.fn(async () => {}),
    cancel: vi.fn(async () => {}),
    tidy: vi.fn(opts.tidy ?? (async (t: string) => ({ text: `Tidy: ${t}`, note: null }))),
    edit: vi.fn(opts.edit ?? (async (t: string, i: string) => `${i}: ${t}`)),
    onLine: vi.fn(async (cb: (l: DictationLine) => void) => { listener = cb; return () => { listener = null; }; }),
  } satisfies DictationClient;
  let now = 1_000;
  const timers: { ms: number; cb: () => void; off: boolean }[] = [];
  const store = createDictationStore(client, {
    now: () => now,
    after: (ms, cb) => { const t = { ms, cb, off: false }; timers.push(t); return () => { t.off = true; }; },
    vocabulary: () => ({ words: ['Annoto'], names: ['Tobias Quellmann'] }),
  });
  void store.getState().init();
  const emit = async (line: Line, session = next) => { listener?.({ ...line, session } as DictationLine); await flush(); await flush(); };
  const inserted: string[] = [];
  const note: DictationTarget & { open: boolean } = { open: true, before: 'To do:', selection: '', insert: (t) => note.open && inserted.push(t) > 0 };
  const later = (ms: number) => { now += ms; };
  return { store, client, emit, inserted, note, later, timers };
}

/** Holds the shortcut, speaks `words`, lets go, and plays the engine's answer. */
async function dictate(s: ReturnType<typeof setup>, words: string[]) {
  s.store.getState().press(s.note);
  await flush();
  await s.emit({ type: 'started' });
  await s.emit({ type: 'heard', source: 'mic' });
  for (const text of words) await s.emit({ type: 'text', final: true, text });
  s.later(TAP_MS + 500);
  s.store.getState().release();
  await s.emit({ type: 'stopped', seconds: 2 });
  await s.emit({ type: 'exited', code: 0 });
}

describe('dictation store', () => {
  it('hold, speak, let go: the tidied text goes in at the caret', async () => {
    const s = setup();
    s.store.getState().press(s.note);
    expect(s.store.getState().phase).toBe('starting');
    await flush();
    await s.emit({ type: 'started' });
    expect(s.store.getState().phase).toBe('listening');
    await s.emit({ type: 'level', mic: 0.7 });
    expect(s.store.getState().level).toBe(0.7);
    await s.emit({ type: 'text', final: true, text: 'ehm ci vediamo' });
    await s.emit({ type: 'text', final: true, text: 'alle 3 anzi alle 4' });
    s.later(TAP_MS + 1_000);
    s.store.getState().release();
    expect(s.client.stop).toHaveBeenCalledOnce();
    expect(s.store.getState().phase).toBe('writing');
    await s.emit({ type: 'stopped', seconds: 3 });
    expect(s.client.tidy).toHaveBeenCalledWith('ehm ci vediamo alle 3 anzi alle 4', { before: 'To do:', words: ['Annoto'], names: ['Tobias Quellmann'], style: 'notes' });
    expect(s.inserted).toEqual(['Tidy: ehm ci vediamo alle 3 anzi alle 4']);
    expect(s.store.getState()).toMatchObject({ phase: 'idle', error: null, notice: null, leftover: null });
  });

  it('a tap keeps listening until the next press', async () => {
    const s = setup();
    s.store.getState().press(s.note);
    await flush();
    await s.emit({ type: 'started' });
    s.later(TAP_MS - 100);
    s.store.getState().release();
    expect(s.store.getState()).toMatchObject({ phase: 'listening', handsFree: true });
    expect(s.client.stop).not.toHaveBeenCalled();
    s.store.getState().press(); // no note needed to end it
    expect(s.client.stop).toHaveBeenCalledOnce();
    expect(s.store.getState().phase).toBe('writing');
  });

  it('a forgotten hands-free dictation stops by itself, and a finished one leaves no timer', async () => {
    const s = setup();
    s.store.getState().press(s.note);
    await flush();
    await s.emit({ type: 'started' });
    s.store.getState().release(); // a tap
    expect(s.timers.map((t) => [t.ms, t.off])).toEqual([[MAX_LISTEN_MS, false]]);
    s.timers[0].cb();
    expect(s.client.stop).toHaveBeenCalledOnce();
    expect(s.timers[0].off).toBe(true);
  });

  it('let go before the microphone opened: stops as soon as it does', async () => {
    const s = setup();
    s.store.getState().press(s.note);
    await flush();
    s.later(TAP_MS + 200);
    s.store.getState().release();
    expect(s.client.stop).not.toHaveBeenCalled();
    await s.emit({ type: 'started' });
    expect(s.client.stop).toHaveBeenCalledOnce();
  });

  it('lines that come before start answers are kept', async () => {
    let answer: (id: number) => void = () => {};
    const s = setup({ start: () => new Promise<number>((r) => { answer = r; }) });
    s.store.getState().press(s.note);
    await s.emit({ type: 'started' }, 7);
    answer(7);
    await flush();
    expect(s.store.getState().phase).toBe('listening');
  });

  it('Esc drops it: nothing goes in, later lines are ignored, the engine is ended', async () => {
    const s = setup();
    s.store.getState().press(s.note);
    await flush();
    await s.emit({ type: 'started' });
    await s.emit({ type: 'text', final: true, text: 'never mind' });
    s.store.getState().cancel();
    expect(s.client.cancel).toHaveBeenCalledOnce();
    expect(s.store.getState().phase).toBe('idle');
    await s.emit({ type: 'stopped', seconds: 1 });
    await s.emit({ type: 'exited', code: null });
    expect(s.inserted).toEqual([]);
    expect(s.store.getState().error).toBeNull();
  });

  it('Esc while tidying: the tidied text never goes in', async () => {
    let finish: (t: string) => void = () => {};
    const s = setup({ tidy: () => new Promise<Tidied>((r) => { finish = (text) => r({ text, note: null }); }) });
    await dictate(s, ['hello']);
    expect(s.store.getState().phase).toBe('writing');
    s.store.getState().press(s.note); // busy writing: not a new dictation
    expect(s.client.start).toHaveBeenCalledOnce();
    s.store.getState().cancel();
    finish('Hello.');
    await flush();
    expect(s.inserted).toEqual([]);
  });

  it('a cancel during the start ends the engine that started anyway', async () => {
    let answer: (id: number) => void = () => {};
    const s = setup({ start: () => new Promise<number>((r) => { answer = r; }) });
    s.store.getState().press(s.note);
    s.store.getState().cancel();
    answer(3);
    await flush();
    expect(s.client.cancel).toHaveBeenCalledTimes(2);
    expect(s.store.getState().phase).toBe('idle');
  });

  it('tidying fails: the text goes in as heard, and says so', async () => {
    const s = setup({ tidy: async () => { throw new Error('The summary engine is not installed yet'); } });
    await dictate(s, ['ci vediamo alle 4']);
    expect(s.inserted).toEqual(['ci vediamo alle 4']);
    expect(s.store.getState().notice).toBe('Put in as heard, not tidied: The summary engine is not installed yet');
  });

  it('a tidy that could not clean up says why, with its text', async () => {
    const s = setup({ tidy: async () => ({ text: 'Ci vediamo alle 4.', note: 'the summary engine is busy with a meeting summary' }) });
    await dictate(s, ['ehm ci vediamo alle 4']);
    expect(s.inserted).toEqual(['Ci vediamo alle 4.']);
    expect(s.store.getState().notice).toBe('Put in as heard, not tidied: the summary engine is busy with a meeting summary');
  });

  it('an empty tidy answer keeps the text as heard', async () => {
    const s = setup({ tidy: async () => ({ text: '  ', note: null }) });
    await dictate(s, ['ok']);
    expect(s.inserted).toEqual(['ok']);
  });

  it('the note was closed meanwhile: the text is kept on screen to copy', async () => {
    const s = setup();
    s.note.open = false;
    await dictate(s, ['keep me']);
    expect(s.store.getState()).toMatchObject({ phase: 'idle', leftover: 'Tidy: keep me' });
    expect(s.store.getState().error).toMatch(/could not go where you dictated/);
    s.store.getState().dismiss();
    expect(s.store.getState()).toMatchObject({ leftover: null, error: null });
  });

  it('silence says to check the microphone; sound without words says so too', async () => {
    const s = setup();
    s.store.getState().press(s.note);
    await flush();
    await s.emit({ type: 'started' });
    s.later(TAP_MS + 500);
    s.store.getState().release();
    await s.emit({ type: 'text', final: true, text: '' });
    await s.emit({ type: 'stopped', seconds: 1 });
    expect(s.store.getState().error).toMatch(/only silence.*microphone/);
    expect(s.client.tidy).not.toHaveBeenCalled();

    await dictate(s, []);
    expect(s.store.getState().error).toMatch(/No words came through/);
  });

  it('the engine refusing to start is a message, not a stuck indicator', async () => {
    const s = setup({ start: async () => { throw new Error("Dictation needs the speech model, which isn't ready yet."); } });
    s.store.getState().press(s.note);
    await flush();
    expect(s.store.getState()).toMatchObject({ phase: 'idle', error: "Dictation needs the speech model, which isn't ready yet." });
  });

  it('a crash keeps what was already heard', async () => {
    const s = setup();
    s.store.getState().press(s.note);
    await flush();
    await s.emit({ type: 'started' });
    await s.emit({ type: 'text', final: true, text: 'first part' });
    await s.emit({ type: 'error', message: 'The microphone stopped: device gone' });
    await s.emit({ type: 'exited', code: 1 });
    expect(s.inserted).toEqual(['first part']);
    expect(s.store.getState()).toMatchObject({ phase: 'idle', error: 'The microphone stopped: device gone' });
  });

  it('a crash before any words says it stopped', async () => {
    const s = setup();
    s.store.getState().press(s.note);
    await flush();
    await s.emit({ type: 'exited', code: 101 });
    expect(s.store.getState()).toMatchObject({ phase: 'idle', error: 'Dictation stopped unexpectedly.' });
  });

  it('with nowhere to put the text the shortcut says where to put the cursor', () => {
    const s = setup();
    s.store.getState().press();
    expect(s.store.getState()).toMatchObject({ phase: 'idle', error: 'Put the cursor in a note or a text field to dictate.' });
    expect(s.client.start).not.toHaveBeenCalled();
  });

  it('the next dictation starts clean', async () => {
    const s = setup({ tidy: async (t) => ({ text: t, note: null }) });
    s.note.open = false;
    await dictate(s, ['one']);
    expect(s.store.getState().leftover).toBe('one');
    s.note.open = true;
    await dictate(s, ['two']);
    expect(s.inserted).toEqual(['two']);
    expect(s.store.getState()).toMatchObject({ leftover: null, error: null });
  });

  it('a click starts hands-free, the next click ends it', async () => {
    const s = setup();
    s.store.getState().toggle(s.note);
    await flush();
    await s.emit({ type: 'started' });
    expect(s.store.getState()).toMatchObject({ phase: 'listening', handsFree: true });
    s.store.getState().release(); // a key let go elsewhere does not end it
    expect(s.client.stop).not.toHaveBeenCalled();
    s.store.getState().toggle(s.note);
    expect(s.client.stop).toHaveBeenCalledOnce();
  });

  it('a place out of view says where the text went', async () => {
    const s = setup();
    const inbox: DictationTarget = { before: '', selection: '', doneNotice: 'Added to the Inbox.', insert: (t) => s.inserted.push(t) > 0 };
    s.store.getState().press(inbox);
    await flush();
    await s.emit({ type: 'started' });
    await s.emit({ type: 'text', final: true, text: 'buy milk' });
    s.later(TAP_MS + 500);
    s.store.getState().release();
    await s.emit({ type: 'stopped', seconds: 1 });
    expect(s.inserted).toEqual(['Tidy: buy milk']);
    expect(s.store.getState().notice).toBe('Added to the Inbox.');
  });

  describe('command mode (a selection)', () => {
    const selected = (s: ReturnType<typeof setup>) => { s.note.selection = 'ci vediamo domani'; };

    it('what is said edits the selection instead of being typed', async () => {
      const s = setup();
      selected(s);
      s.store.getState().press(s.note);
      expect(s.store.getState().editing).toBe(true);
      await flush();
      await s.emit({ type: 'started' });
      await s.emit({ type: 'text', final: true, text: 'traducilo in inglese' });
      s.later(TAP_MS + 500);
      s.store.getState().release();
      await s.emit({ type: 'stopped', seconds: 1 });
      expect(s.client.edit).toHaveBeenCalledWith('ci vediamo domani', 'traducilo in inglese');
      expect(s.client.tidy).not.toHaveBeenCalled();
      expect(s.inserted).toEqual(['traducilo in inglese: ci vediamo domani']);
      expect(s.store.getState()).toMatchObject({ phase: 'idle', editing: false, error: null });
    });

    it('a failed edit leaves the selection as it was and says so', async () => {
      const s = setup({ edit: async () => { throw new Error('The summary engine is not installed yet'); } });
      selected(s);
      await dictate(s, ['make it shorter']);
      expect(s.inserted).toEqual([]);
      expect(s.store.getState().error).toBe('The selection was not edited: The summary engine is not installed yet');
    });

    it('a crash never types the instruction over the selection', async () => {
      const s = setup();
      selected(s);
      s.store.getState().press(s.note);
      await flush();
      await s.emit({ type: 'started' });
      await s.emit({ type: 'text', final: true, text: 'make it shorter' });
      await s.emit({ type: 'exited', code: 1 });
      expect(s.inserted).toEqual([]);
      expect(s.store.getState().error).toBe('Dictation stopped unexpectedly.');
    });
  });
});
