import { describe, it, expect, vi } from 'vitest';
import type { ProseMirrorJSON } from '../types/domain';
import type { Line, ListenClient, ListenEvent, ModelState, Permissions, Summary, SummaryPart } from '../lib/listen/types';
import { createListenStore, needsSetup, type ListenDeps } from './useListenStore';

const START = new Date(2026, 9, 19, 10, 0, 0);
const NO_CALL = "Annoto can't hear the call — only your microphone is recorded.";
const NO_TRANSCRIPT = 'No transcript — the speech model was still downloading.';

/** A client the test drives: `emit` plays a helper line. */
const PART: SummaryPart = { notes: 'Release on Friday.', moments: [{ at: '00:10', title: 'Release', line: 'Moved to Friday.' }] };
const SUMMARY: Summary = { summary: 'The release moves to Friday.', key_moments: [{ at: '00:10', title: 'Release', line: 'Moved to Friday.' }] };

function fakeClient(audio: (path: string) => Promise<string> = async () => 'AAAA', running = false, model: ModelState = { state: 'ready' }, summaryModel: ModelState = { state: 'ready' }, permissions: Permissions = { mic: 'granted', call: 'askable' }) {
  let listener: ((e: ListenEvent) => void) | null = null;
  const allowed = { current: permissions };
  const client = {
    check: vi.fn(async () => ({ supported: true, model, summaryModel, permissions: allowed.current })),
    checkAudio: vi.fn(async (_sources: 'mic' | 'call' | 'both', _seconds: number) => {}),
    onCheck: vi.fn(async () => () => {}),
    summaryPart: vi.fn(async (_transcript: string) => PART),
    summaryWhole: vi.fn(async (_parts: SummaryPart[]) => SUMMARY),
    start: vi.fn(async () => {}),
    retryModel: vi.fn(async () => {}), resetMic: vi.fn(async () => {}),
    stop: vi.fn(async () => {}),
    status: vi.fn(async () => ({ running })),
    audio: vi.fn(audio),
    onEvent: vi.fn(async (cb: (e: ListenEvent) => void) => { listener = cb; return () => { listener = null; }; }),
  } satisfies ListenClient;
  const emit = async (e: ListenEvent) => { listener?.(e); await new Promise((r) => setTimeout(r, 0)); await new Promise((r) => setTimeout(r, 0)); };
  return { client, emit, allowed };
}

function memoryStorage(seed: Record<string, string> = {}) {
  const map = new Map(Object.entries(seed));
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), removeItem: (k: string) => void map.delete(k) };
}

async function setup(opts: { audio?: (path: string) => Promise<string>; seed?: Record<string, string>; running?: boolean; appendFails?: boolean; model?: ModelState; summaryModel?: ModelState; permissions?: Permissions } = {}) {
  const { client, emit, allowed } = fakeClient(opts.audio, opts.running, opts.model, opts.summaryModel, opts.permissions);
  const appended: [string, ProseMirrorJSON[]][] = [];
  let now = START;
  const storage = memoryStorage(opts.seed);
  const focus: { current: (() => void) | null } = { current: null };
  const saveAudio = vi.fn(async (_data: string, _name: string) => 'att1');
  const dropAudio = vi.fn(async (_id: string) => {});
  const deps: ListenDeps = {
    appendToNote: async (id, blocks) => { if (opts.appendFails) throw new Error('The note was deleted'); appended.push([id, blocks]); },
    saveAudio,
    dropAudio,
    setRecordingSummary: vi.fn(async (_noteId: string, _recordingId: string, _summary: Summary) => {}),
    now: () => now,
    storage,
    onFocus: (cb: () => void) => { focus.current = cb; },
  };
  const store = createListenStore(client, deps);
  await store.getState().init();
  return { store, client, emit, appended, storage, saveAudio, dropAudio, deps, allowed, focus, setNow: (d: Date) => { now = d; } };
}

const text = (b: ProseMirrorJSON) => JSON.stringify(b).match(/"text":"([^"]*)"/g)?.map((t) => t.slice(8, -1)).join('') ?? '';
const shape = (blocks: ProseMirrorJSON[]) => blocks.map((b) => (b.type === 'meetingRecording' ? ['meetingRecording', b.attrs?.attachmentId ?? null, b.attrs?.duration ?? 0, (b.content ?? []).map(text)] : [b.type, text(b)]));
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('recording store', () => {
  it('records into the note: live lines show, finals are kept, stop writes audio then the transcript once', async () => {
    const { store, client, emit, appended, storage, saveAudio } = await setup();
    await store.getState().start('n1', 'Sync');
    expect(client.start).toHaveBeenCalledWith();
    await emit({ type: 'started', mic: true, system: true, transcribing: true });
    expect(store.getState().status).toBe('recording');
    await emit({ type: 'text', source: 'mic', final: true, text: 'Hello everyone.', at: 2 });
    await emit({ type: 'text', source: 'system', final: false, text: 'Sampl', at: 4 });
    expect(store.getState().live.system).toBe('Sampl');
    expect(store.getState().lines).toEqual([{ source: 'mic', text: 'Hello everyone.', at: 2 }]);
    await store.getState().stop();
    expect(client.stop).toHaveBeenCalled();
    await emit({ type: 'stopped', audio: '/rec/1/meeting.webm', seconds: 61, transcribed: true });
    await emit({ type: 'exited', code: 0 });
    expect(saveAudio.mock.calls[0][1]).toBe('Sync.webm');
    expect(appended.map(([id, blocks]) => [id, shape(blocks)])).toEqual([['n1', [['meetingRecording', 'att1', 61, ['10:00 You: Hello everyone.']]]]]);
    expect(storage.getItem('annoto.listen.pending')).toBeNull();
    expect(store.getState().status).toBe('idle');
  });

  it('a refused source shows a warning and recording goes on', async () => {
    const { store, emit } = await setup();
    await store.getState().start('n1', 'Sync');
    await emit({ type: 'started', mic: true, system: false, transcribing: true });
    expect(store.getState().warning).toBe(NO_CALL);
    expect(store.getState().status).toBe('recording');
  });

  it('after a crash the lines received so far are written, without audio', async () => {
    const { store, emit, appended } = await setup();
    await store.getState().start('n1', 'Sync');
    await emit({ type: 'started', mic: true, system: true, transcribing: true });
    await emit({ type: 'text', source: 'system', final: true, text: 'Samples on Friday.', at: 30 });
    await emit({ type: 'exited', code: 1 });
    expect(shape(appended[0][1])).toEqual([['meetingRecording', null, 0, ['10:00 Others: Samples on Friday.']]]);
    expect(store.getState().status).toBe('idle');
  });

  it('a recording left by a quit is written at the next start', async () => {
    const pending = { noteId: 'n9', noteTitle: 'Sync', startedAt: START.toISOString(), lines: [{ source: 'mic', text: 'Left over.', at: 0 }] };
    const { appended, storage } = await setup({ seed: { 'annoto.listen.pending': JSON.stringify(pending) } });
    expect(appended.map(([id, blocks]) => [id, shape(blocks)])).toEqual([['n9', [['meetingRecording', null, 0, ['10:00 You: Left over.']]]]]);
    expect(storage.getItem('annoto.listen.pending')).toBeNull();
  });

  it('no auto-stop while people keep talking past the end; stops 3 min after the last line', async () => {
    const { store, client, emit, setNow } = await setup();
    await store.getState().start('n1', 'Sync', { endsAt: new Date(2026, 9, 19, 10, 30).toISOString() });
    await emit({ type: 'started', mic: true, system: true, transcribing: true });
    setNow(new Date(2026, 9, 19, 10, 40));
    await emit({ type: 'text', source: 'system', final: true, text: 'One more thing.', at: 2400 });
    setNow(new Date(2026, 9, 19, 10, 42));
    store.getState().tick();
    expect(client.stop).not.toHaveBeenCalled();
    setNow(new Date(2026, 9, 19, 10, 43, 1));
    store.getState().tick();
    expect(client.stop).toHaveBeenCalled();
  });

  it('audio over the limit is dropped with a line, the transcript stays', async () => {
    const { store, emit, appended } = await setup({ audio: async () => { throw new Error('Too long'); } });
    await store.getState().start('n1', 'Sync');
    await emit({ type: 'started', mic: true, system: true, transcribing: true });
    await emit({ type: 'text', source: 'mic', final: true, text: 'Hello.', at: 0 });
    await emit({ type: 'stopped', audio: '/rec/1/meeting.webm', seconds: 7300, transcribed: true });
    expect(shape(appended[0][1])).toEqual([['meetingRecording', null, 7300, ['The audio was too long to attach.', '10:00 You: Hello.']]]);
  });

  it('a crash says so: what was heard is written and the person is told', async () => {
    const { store, emit } = await setup();
    await store.getState().start('n1', 'Sync');
    await emit({ type: 'started', mic: true, system: true, transcribing: true });
    await emit({ type: 'exited', code: 1 });
    expect(store.getState().error).toBe('The recording stopped unexpectedly — what was heard is in the note.');
  });

  it('a meeting deleted while it records keeps none of its audio', async () => {
    const { store, emit, saveAudio, dropAudio } = await setup({ appendFails: true });
    await store.getState().start('n1', 'Sync');
    await emit({ type: 'started', mic: true, system: true, transcribing: true });
    await emit({ type: 'stopped', audio: '/rec/1/meeting.webm', seconds: 61, transcribed: true });
    expect(saveAudio).toHaveBeenCalledTimes(1);
    expect(dropAudio).toHaveBeenCalledWith('att1');
  });

  it("a transcript that can't be written stays saved for the next launch, and the person is told", async () => {
    const { store, emit, storage } = await setup({ appendFails: true });
    await store.getState().start('n1', 'Sync');
    await emit({ type: 'started', mic: true, system: true, transcribing: true });
    await emit({ type: 'text', source: 'mic', final: true, text: 'Keep me.', at: 0 });
    await emit({ type: 'stopped', audio: null, seconds: 5, transcribed: true });
    expect(store.getState().error).toBe("Couldn't write the transcript into the note (The note was deleted). Annoto will try again next time it starts.");
    expect(JSON.parse(storage.getItem('annoto.listen.pending')!).lines).toEqual([{ source: 'mic', text: 'Keep me.', at: 0 }]);
    expect(store.getState().status).toBe('idle');
  });

  it('after a reload during a recording, the running recording is taken back, not written out', async () => {
    const pending = { noteId: 'n9', noteTitle: 'Sync', startedAt: START.toISOString(), lines: [{ source: 'mic', text: 'Before the reload.', at: 0 }] };
    const { store, appended, emit } = await setup({ running: true, seed: { 'annoto.listen.pending': JSON.stringify(pending) } });
    expect(appended).toEqual([]);
    expect(store.getState()).toMatchObject({ status: 'recording', noteId: 'n9', noteTitle: 'Sync', lines: pending.lines });
    await emit({ type: 'text', source: 'system', final: true, text: 'After it.', at: 40 });
    expect(store.getState().lines.map((l) => l.text)).toEqual(['Before the reload.', 'After it.']);
  });

  it('a recording running with nothing to show for it is stopped, not left invisible', async () => {
    const { client } = await setup({ running: true });
    expect(client.stop).toHaveBeenCalled();
  });

  it("says when the call has made no sound for 30 s while you talk, and takes it back once the call is heard", async () => {
    const { store, emit, setNow } = await setup();
    await store.getState().start('n1', 'Sync');
    await emit({ type: 'started', mic: true, system: true, transcribing: true });
    await emit({ type: 'heard', source: 'mic' });
    await emit({ type: 'text', source: 'mic', final: true, text: 'Can you hear me?', at: 3 });
    setNow(new Date(2026, 9, 19, 10, 0, 20));
    store.getState().tick();
    expect(store.getState().warning).toBeNull();
    setNow(new Date(2026, 9, 19, 10, 0, 31));
    store.getState().tick();
    expect(store.getState().warning).toBe('No sound from the call yet — if the others are talking: on a Mac, allow Annoto in System Settings → Privacy & Security → Screen & System Audio Recording; elsewhere, check the call plays on the default speakers.');
    await emit({ type: 'heard', source: 'system' });
    expect(store.getState().warning).toBeNull();
  });

  it('a recording without the model is not cut at the meeting end: with no transcript, quiet cannot be told from talk', async () => {
    const { store, client, emit, setNow } = await setup({ model: { state: 'downloading', progress: 0.3 } });
    await store.getState().start('n1', 'Sync', { endsAt: new Date(2026, 9, 19, 10, 30).toISOString() });
    await emit({ type: 'started', mic: true, system: true, transcribing: false });
    setNow(new Date(2026, 9, 19, 10, 45));
    store.getState().tick();
    expect(client.stop).not.toHaveBeenCalled();
  });

  it('the call heard before the recorder said it started still counts', async () => {
    const { store, emit, setNow } = await setup();
    await store.getState().start('n1', 'Sync');
    await emit({ type: 'heard', source: 'system' });
    await emit({ type: 'started', mic: true, system: true, transcribing: true });
    await emit({ type: 'text', source: 'mic', final: true, text: 'Can you hear me?', at: 3 });
    setNow(new Date(2026, 9, 19, 10, 0, 31));
    store.getState().tick();
    expect(store.getState().warning).toBeNull();
  });

  it('a model event while the first check is under way is not lost', async () => {
    const { client, emit } = fakeClient(undefined, false, { state: 'downloading', progress: 0.9 });
    client.check.mockImplementation(async () => {
      void emit({ type: 'model', state: 'ready' });
      return { supported: true, model: { state: 'downloading', progress: 0.9 }, summaryModel: { state: 'ready' }, permissions: { mic: 'granted', call: 'askable' } };
    });
    const store = createListenStore(client, { appendToNote: async () => {}, saveAudio: async () => 'a', setRecordingSummary: async () => {}, now: () => START, storage: null });
    await store.getState().init();
    expect(store.getState().model).toEqual({ state: 'ready' });
  });

  it('a missing transcript says why: a failed download, or a model that would not load', async () => {
    const failed = await setup({ model: { state: 'failed', message: 'HTTP 503 for encoder.int8.onnx' } });
    await failed.store.getState().start('n1', 'Sync');
    await failed.emit({ type: 'started', mic: true, system: true, transcribing: false });
    await failed.emit({ type: 'stopped', audio: null, seconds: 5, transcribed: false });
    expect(shape(failed.appended[0][1])).toEqual([['meetingRecording', null, 5, ["No transcript — the speech model couldn't be downloaded."]]]);
    const broken = await setup();
    await broken.store.getState().start('n1', 'Sync');
    await broken.emit({ type: 'started', mic: true, system: true, transcribing: false });
    await broken.emit({ type: 'stopped', audio: null, seconds: 5, transcribed: false });
    expect(shape(broken.appended[0][1])).toEqual([['meetingRecording', null, 5, ["No transcript — the speech model couldn't be loaded."]]]);
  });

  it('the waveform keeps the louder side of the last 48 levels while recording, and empties after', async () => {
    const { store, emit } = await setup();
    await store.getState().start('n1', 'Sync');
    await emit({ type: 'started', mic: true, system: true, transcribing: true });
    await emit({ type: 'level', mic: 0.4, system: 0.7 });
    expect(store.getState().history).toEqual([0.7]);
    for (let i = 0; i < 50; i++) await emit({ type: 'level', mic: i / 100, system: 0 });
    expect(store.getState().history).toHaveLength(48);
    expect(store.getState().history.at(-1)).toBe(0.49);
    await emit({ type: 'stopped', audio: null, seconds: 5, transcribed: true });
    expect(store.getState().history).toEqual([]);
  });

  it('the hidden column is remembered for this viewer', async () => {
    const { store, storage } = await setup();
    expect(store.getState().railHidden).toBe(false);
    store.getState().setRailHidden(true);
    expect(storage.getItem('annoto.listen.railHidden')).toBe('1');
    expect((await setup({ seed: { 'annoto.listen.railHidden': '1' } })).store.getState().railHidden).toBe(true);
    store.getState().setRailHidden(false);
    expect(storage.getItem('annoto.listen.railHidden')).toBeNull();
  });

  it('a recording written into its note says so until the next one or a dismiss', async () => {
    const { store, emit } = await setup();
    await store.getState().start('n1', 'Sync');
    await emit({ type: 'started', mic: true, system: true, transcribing: true });
    await emit({ type: 'text', source: 'mic', final: true, text: 'Hello.', at: 0 });
    await emit({ type: 'stopped', audio: null, seconds: 1920, transcribed: true });
    expect(store.getState().finished).toEqual({ noteId: 'n1', seconds: 1920, kind: 'transcript' });
    store.getState().dismissFinished();
    expect(store.getState().finished).toBeNull();
    await emit({ type: 'exited', code: 0 });
    await store.getState().start('n1', 'Sync');
    expect(store.getState().finished).toBeNull();
  });

  it('without a transcript the done line says the recording was added, and how long it really ran', async () => {
    const { store, emit, setNow } = await setup({ model: { state: 'downloading', progress: 0.3 } });
    await store.getState().start('n1', 'Sync');
    await emit({ type: 'started', mic: true, system: true, transcribing: false });
    setNow(new Date(2026, 9, 19, 10, 32));
    await emit({ type: 'stopped', audio: null, seconds: 0, transcribed: false });
    expect(store.getState().finished).toEqual({ noteId: 'n1', seconds: 1920, kind: 'recording' });
  });

  it('nothing heard and nothing kept: the done line says the note is unchanged', async () => {
    const { store, emit } = await setup();
    await store.getState().start('n1', 'Sync');
    await emit({ type: 'started', mic: true, system: true, transcribing: true });
    await emit({ type: 'stopped', audio: null, seconds: 5, transcribed: true });
    expect(store.getState().finished).toEqual({ noteId: 'n1', seconds: 5, kind: 'nothing' });
  });

  it('a crash is not announced as done', async () => {
    const { store, emit } = await setup();
    await store.getState().start('n1', 'Sync');
    await emit({ type: 'started', mic: true, system: true, transcribing: true });
    await emit({ type: 'exited', code: 1 });
    expect(store.getState().finished).toBeNull();
  });

  it('a backchannel line clears the live line but is not kept', async () => {
    const { store, emit } = await setup();
    await store.getState().start('n1', 'Sync');
    await emit({ type: 'started', mic: true, system: true, transcribing: true });
    await emit({ type: 'text', source: 'mic', final: false, text: 'Yea', at: 3 });
    await emit({ type: 'text', source: 'mic', final: true, text: 'Yeah.', at: 3 });
    expect(store.getState().lines).toEqual([]);
    expect(store.getState().live.mic).toBeUndefined();
  });

  const say = (emit: (e: ListenEvent) => Promise<void>, at: number, text = `Line at ${at}.`) => emit({ type: 'text', source: 'system', final: true, text, at });

  it('a line read again takes the place of the first', async () => {
    const { store, emit, storage } = await setup();
    await store.getState().start('n1', 'Sync');
    await emit({ type: 'text', source: 'mic', final: true, text: 'Not so.', at: 2 });
    await emit({ type: 'text', source: 'system', final: true, text: 'Yeah.', at: 4 });
    await emit({ type: 'text', source: 'system', final: true, text: 'Bub.', at: 6 });
    await emit({ type: 'text', source: 'mic', final: false, text: 'Allora', at: 8 });
    await emit({ type: 'text', source: 'mic', final: true, again: true, text: 'Non lo so.', at: 2 });
    // Not kept the first time: it is now. Nothing left of it: it goes.
    await emit({ type: 'text', source: 'system', final: true, again: true, text: 'Era ora.', at: 4 });
    await emit({ type: 'text', source: 'system', final: true, again: true, text: '', at: 6 });
    expect(store.getState().lines).toEqual([{ source: 'mic', text: 'Non lo so.', at: 2 }, { source: 'system', text: 'Era ora.', at: 4 }]);
    expect(store.getState().live.mic).toBe('Allora');
    expect(JSON.parse(storage.getItem('annoto.listen.pending') ?? '{}').lines).toHaveLength(2);
  });

  it('a line read again after its part was summarized has every part made again at the stop', async () => {
    const { store, client, emit } = await setup();
    await store.getState().start('n1', 'Sync');
    await emit({ type: 'started', mic: true, system: true, transcribing: true });
    await emit({ type: 'text', source: 'mic', final: true, text: 'Not so.', at: 2 });
    await emit({ type: 'text', source: 'mic', final: true, text: 'Allora, passiamo al budget.', at: 301 });
    expect(client.summaryPart).toHaveBeenCalledTimes(1);
    await emit({ type: 'text', source: 'mic', final: true, again: true, text: 'Non lo so.', at: 2 });
    await emit({ type: 'stopped', audio: null, seconds: 320, transcribed: true });
    await vi.waitFor(() => expect(client.summaryWhole).toHaveBeenCalled());
    expect(client.summaryPart.mock.calls.slice(1)).toEqual([['00:02 You: Non lo so.'], ['05:01 You: Allora, passiamo al budget.']]);
  });

  it('a line first kept when it is read again, after its part was cut, goes back to its own part', async () => {
    const { store, client, emit } = await setup();
    await store.getState().start('n1', 'Sync');
    await emit({ type: 'started', mic: true, system: true, transcribing: true });
    await emit({ type: 'text', source: 'mic', final: true, text: 'Partiamo dai costi.', at: 2 });
    await emit({ type: 'text', source: 'system', final: true, text: 'Yeah.', at: 30 });
    await emit({ type: 'text', source: 'mic', final: true, text: 'Ora il calendario.', at: 60 });
    await emit({ type: 'text', source: 'mic', final: true, text: 'Allora, passiamo al budget.', at: 301 });
    await emit({ type: 'text', source: 'system', final: true, again: true, text: 'Era ora.', at: 30 });
    // Every part is made again at the stop: none is made for nothing in the meantime.
    await emit({ type: 'text', source: 'mic', final: true, text: 'Ultimo punto.', at: 601 });
    await flush();
    expect(client.summaryPart).toHaveBeenCalledTimes(1);
    await emit({ type: 'stopped', audio: null, seconds: 620, transcribed: true });
    await vi.waitFor(() => expect(client.summaryWhole).toHaveBeenCalled());
    expect(client.summaryPart.mock.calls.slice(1)).toEqual([
      ['00:02 You: Partiamo dai costi.\n00:30 Others: Era ora.\n01:00 You: Ora il calendario.'],
      ['05:01 You: Allora, passiamo al budget.'],
      ['10:01 You: Ultimo punto.'],
    ]);
  });

  it('the shape of the sound goes into the block', async () => {
    const { store, emit, appended } = await setup();
    await store.getState().start('n1', 'Sync');
    await emit({ type: 'started', mic: true, system: true, transcribing: true });
    await emit({ type: 'stopped', audio: '/rec/1/meeting.webm', seconds: 61, transcribed: true, peaks: [0.1, 0.8] });
    expect(appended[0][1][0].attrs?.peaks).toEqual([0.1, 0.8]);
  });

  it('parts are cut every five minutes of speech', async () => {
    const { store, client, emit } = await setup();
    await store.getState().start('n1', 'Sync');
    await emit({ type: 'started', mic: true, system: true, transcribing: true });
    for (const at of [0, 120, 299, 300, 450, 599, 610]) await say(emit, at);
    await flush();
    expect(client.summaryPart).toHaveBeenCalledTimes(2);
    const [first, second] = client.summaryPart.mock.calls.map((c) => c[0]);
    expect(first).toContain('00:00 Others: Line at 0.');
    expect(first).toContain('04:59 Others: Line at 299.');
    expect(first).not.toContain('Line at 300.');
    expect(second).toContain('05:00 Others: Line at 300.');
    expect(second).toContain('09:59 Others: Line at 599.');
    expect(second).not.toContain('Line at 610.');
  });

  it('a line that ends after its part was cut still reaches the summary', async () => {
    const { store, client, emit } = await setup();
    await store.getState().start('n1', 'Sync');
    await emit({ type: 'started', mic: true, system: true, transcribing: true });
    await say(emit, 10);
    await say(emit, 301);
    // A long line that began before the five minutes ends after a short one that began after them.
    await say(emit, 296, 'Late line.');
    await emit({ type: 'stopped', audio: null, seconds: 320, transcribed: true });
    await flush();
    const asked = client.summaryPart.mock.calls.map((c) => c[0]).join('\n');
    expect(asked).toContain('Late line.');
    expect(asked.match(/Line at 10\./g)).toHaveLength(1);
  });

  it('the stop writes the block, then the summary on it', async () => {
    const { store, client, emit, appended, deps } = await setup();
    await store.getState().start('n1', 'Sync');
    await emit({ type: 'started', mic: true, system: true, transcribing: true });
    await say(emit, 2);
    await say(emit, 10);
    await emit({ type: 'stopped', audio: null, seconds: 12, transcribed: true });
    await flush();
    const block = appended[0][1][0];
    expect(block.type).toBe('meetingRecording');
    expect(block.attrs?.lines).toEqual([{ source: 'system', text: 'Line at 2.', at: 2 }, { source: 'system', text: 'Line at 10.', at: 10 }]);
    expect(client.summaryPart).toHaveBeenCalledTimes(1);
    expect(client.summaryWhole).toHaveBeenCalledWith([PART]);
    expect(deps.setRecordingSummary).toHaveBeenCalledWith('n1', block.attrs?.recordingId, SUMMARY);
    expect(store.getState().summarizing).toBeNull();
  });

  it('the stop waits for the part in flight', async () => {
    const { store, client, emit } = await setup();
    let release: (p: SummaryPart) => void = () => {};
    client.summaryPart.mockImplementationOnce(() => new Promise<SummaryPart>((r) => { release = r; }));
    await store.getState().start('n1', 'Sync');
    await emit({ type: 'started', mic: true, system: true, transcribing: true });
    await say(emit, 5);
    await say(emit, 305);
    await emit({ type: 'stopped', audio: null, seconds: 310, transcribed: true });
    await flush();
    expect(store.getState().summarizing).toMatchObject({ noteId: 'n1' });
    expect(client.summaryWhole).not.toHaveBeenCalled();
    release({ ...PART, notes: 'first' });
    await flush(); await flush(); await flush();
    expect(client.summaryPart).toHaveBeenCalledTimes(2);
    expect(client.summaryWhole).toHaveBeenCalledTimes(1);
    expect(client.summaryWhole.mock.calls[0][0].map((p) => p.notes)).toEqual(['first', PART.notes]);
  });

  it('a failed summary keeps the transcript and offers Try again', async () => {
    const { store, client, emit, appended, deps } = await setup();
    client.summaryWhole.mockRejectedValueOnce(new Error('The summary engine did not start in time'));
    await store.getState().start('n1', 'Sync');
    await emit({ type: 'started', mic: true, system: true, transcribing: true });
    await say(emit, 2);
    await emit({ type: 'stopped', audio: null, seconds: 5, transcribed: true });
    await flush(); await flush();
    const block = appended[0][1][0];
    expect(store.getState().summaryError).toEqual({ noteId: 'n1', recordingId: block.attrs?.recordingId, message: 'The summary engine did not start in time' });
    await store.getState().summarize('n1', block.attrs?.recordingId as string, block.attrs?.lines as Line[]);
    expect(deps.setRecordingSummary).toHaveBeenCalledWith('n1', block.attrs?.recordingId, SUMMARY);
    expect(store.getState().summaryError).toBeNull();
  });

  it('without the summary model the block is written without a summary', async () => {
    const { store, client, emit, appended, deps } = await setup({ summaryModel: { state: 'downloading', progress: 0.4 } });
    await store.getState().start('n1', 'Sync');
    await emit({ type: 'started', mic: true, system: true, transcribing: true });
    for (const at of [0, 310]) await say(emit, at);
    await emit({ type: 'stopped', audio: null, seconds: 320, transcribed: true });
    await flush();
    expect(client.summaryPart).not.toHaveBeenCalled();
    expect(deps.setRecordingSummary).not.toHaveBeenCalled();
    expect(store.getState().summaryError).toBeNull();
    expect(appended[0][1][0].attrs?.summary).toBeNull();
  });

  it('the summary model events are kept', async () => {
    const { store, emit } = await setup({ summaryModel: { state: 'downloading', progress: 0.1 } });
    await emit({ type: 'summaryModel', state: 'ready' });
    expect(store.getState().summaryModel).toEqual({ state: 'ready' });
  });

  it('one recording at a time', async () => {
    const { store, client } = await setup();
    await store.getState().start('n1', 'Sync');
    await store.getState().start('n2', 'Other');
    expect(client.start).toHaveBeenCalledTimes(1);
    expect(store.getState().noteId).toBe('n1');
  });

  it('model events keep the strip informed and Try again asks the app', async () => {
    const { store, client, emit } = await setup({ model: { state: 'downloading', progress: 0.1 } });
    expect(store.getState().model).toEqual({ state: 'downloading', progress: 0.1 });
    await emit({ type: 'model', state: 'downloading', progress: 0.45 });
    expect(store.getState().model).toEqual({ state: 'downloading', progress: 0.45 });
    await emit({ type: 'model', state: 'failed', message: 'HTTP 503 for encoder.int8.onnx' });
    expect(store.getState().model).toEqual({ state: 'failed', message: 'HTTP 503 for encoder.int8.onnx' });
    await store.getState().retryModel();
    expect(client.retryModel).toHaveBeenCalled();
  });

  it('a recording without the model says so and its note gets the line', async () => {
    const { store, emit, appended } = await setup({ model: { state: 'downloading', progress: 0.3 } });
    await store.getState().start('n1', 'Sync');
    await emit({ type: 'started', mic: true, system: true, transcribing: false });
    expect(store.getState().deferred).toBe(true);
    await emit({ type: 'stopped', audio: null, seconds: 5, transcribed: false });
    expect(appended.map(([id, blocks]) => [id, shape(blocks)])).toEqual([['n1', [['meetingRecording', null, 5, [NO_TRANSCRIPT]]]]]);
    expect(store.getState().deferred).toBe(false);
  });
});

describe('what recording still needs', () => {
  const asked = { 'annoto.listen.callAudio': 'asked' };

  it('nothing is missing once both models are ready, the microphone allowed and call audio asked', async () => {
    const { store } = await setup({ seed: asked });
    expect(needsSetup(store.getState())).toBe(false);
  });

  it('a model coming or failed, a microphone not allowed, or call audio never asked needs setup', async () => {
    expect(needsSetup((await setup({ seed: asked, model: { state: 'downloading', progress: 0.2 } })).store.getState())).toBe(true);
    expect(needsSetup((await setup({ seed: asked, summaryModel: { state: 'failed', message: 'HTTP 503' } })).store.getState())).toBe(true);
    expect(needsSetup((await setup({ seed: asked, permissions: { mic: 'denied', call: 'askable' } })).store.getState())).toBe(true);
    expect(needsSetup((await setup({ seed: asked, permissions: { mic: 'undetermined', call: 'askable' } })).store.getState())).toBe(true);
    expect(needsSetup((await setup()).store.getState())).toBe(true);
  });

  it('what cannot be acted on needs nothing', async () => {
    expect(needsSetup((await setup({ summaryModel: { state: 'unavailable' }, permissions: { mic: 'none', call: 'none' } })).store.getState())).toBe(false);
    expect(needsSetup((await setup({ permissions: { mic: 'granted', call: 'unavailable' } })).store.getState())).toBe(false);
  });

  it('starting a recording asks for call audio, and hearing the call allows it', async () => {
    const { store, emit, storage } = await setup();
    expect(store.getState().callAudio).toBe('never');
    await store.getState().start('n1', 'Sync');
    expect(store.getState().callAudio).toBe('asked');
    await emit({ type: 'started', mic: true, system: true, transcribing: true });
    await emit({ type: 'heard', source: 'system' });
    expect(store.getState().callAudio).toBe('heard');
    expect(storage.getItem('annoto.listen.callAudio')).toBe('heard');
  });

  it('a call silent for 30 s while you talk goes back to asking', async () => {
    const { store, emit, setNow } = await setup({ seed: { 'annoto.listen.callAudio': 'heard' } });
    await store.getState().start('n1', 'Sync');
    await emit({ type: 'started', mic: true, system: true, transcribing: true });
    await emit({ type: 'text', source: 'mic', final: true, text: 'Can you hear me?', at: 3 });
    setNow(new Date(2026, 9, 19, 10, 0, 31));
    store.getState().tick();
    expect(store.getState().callAudio).toBe('silent');
  });

  it('recheck reads the permissions again', async () => {
    const { store, client, allowed } = await setup({ permissions: { mic: 'undetermined', call: 'askable' } });
    allowed.current = { mic: 'granted', call: 'askable' };
    await store.getState().recheck();
    expect(client.check).toHaveBeenCalledTimes(2);
    expect(store.getState().permissions).toEqual({ mic: 'granted', call: 'askable' });
  });

  it('a Test or Allow can set what is known of call audio', async () => {
    const { store, storage } = await setup();
    store.getState().setCallAudio('asked');
    expect(store.getState().callAudio).toBe('asked');
    expect(storage.getItem('annoto.listen.callAudio')).toBe('asked');
  });

  it('coming back to the window reads the permissions again', async () => {
    const { store, allowed, focus } = await setup({ permissions: { mic: 'denied', call: 'askable' } });
    allowed.current = { mic: 'granted', call: 'askable' };
    focus.current?.();
    await flush();
    expect(store.getState().permissions.mic).toBe('granted');
  });
});
