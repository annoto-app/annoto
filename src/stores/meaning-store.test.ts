import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MeaningClient, MeaningModel } from '../lib/meaning/client';
import type { MeaningRepo, MeaningRow } from '../lib/db/MeaningRepo';
import { createMeaningStore, type NoteText } from './useMeaningStore';

const READY: MeaningModel = { state: 'ready', bytes: 350, have: 350 };
const always = () => true;

function setup(notes: Record<string, NoteText>, model: MeaningModel = READY) {
  const kept = new Map<string, MeaningRow>();
  const repo: MeaningRepo = {
    // As in the database: the last written first.
    waiting: async (limit) => {
      const ids = Object.keys(notes).filter((id) => !kept.has(id));
      return { total: ids.length, notes: ids.slice(0, limit).map((objectId) => ({ objectId, stamp: `s-${objectId}` })) };
    },
    save: async (row) => { kept.set(row.objectId, row); },
    size: async () => ({ notes: Object.keys(notes).length, bytes: kept.size * 10 }),
    clear: async () => { kept.clear(); },
  };
  let tell: (m: MeaningModel) => void = () => {};
  const client = {
    model: vi.fn(async () => model),
    onModel: vi.fn(async (cb: typeof tell) => { tell = cb; return () => {}; }),
    download: vi.fn(async () => {}), stop: vi.fn(async () => {}), remove: vi.fn(async () => {}),
    embed: vi.fn<MeaningClient['embed']>(async (pieces, gist) => ({ pieces: 'aa'.repeat(pieces.length), gist: gist === null ? '' : 'bb' })),
    search: vi.fn(async () => [{ objectId: 'a', score: 0.5, pieces: [0] }]),
    alike: vi.fn(async () => []),
  } satisfies MeaningClient;
  const store = createMeaningStore({ client, repo, read: async (id) => notes[id] ?? null });
  return { store, client, kept, tell: (m: MeaningModel) => tell(m) };
}

const note = (title: string, pieces: number): NoteText => ({ title, gist: title, pieces: Array.from({ length: pieces }, (_, i) => ({ heading: '', text: `${title} ${i}` })) });

describe('meaning store', () => {
  beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it('reads each waiting note, a long one a few dozen pieces at a time, with one gist', async () => {
    const { store, client, kept } = setup({ a: note('Offsite', 2), b: note('Long meeting', 70) });
    await store.getState().init();
    expect(store.getState().waiting).toBe(2);
    await store.getState().pass(always);
    expect(client.embed.mock.calls.map(([pieces, gist]) => [pieces.length, gist])).toEqual([[2, 'Offsite'], [32, 'Long meeting'], [32, null], [6, null]]);
    expect(kept.get('b')).toEqual({ objectId: 'b', stamp: 's-b', gist: 'bb', pieces: 'aa'.repeat(70) });
    expect(store.getState()).toMatchObject({ waiting: 0, size: { notes: 2, bytes: 20 } });
  });

  it('says how far it is while it reads', async () => {
    const { store, client } = setup({ a: note('A', 1), b: note('B', 1), c: note('C', 1) });
    await store.getState().init();
    const seen: [number, number][] = [];
    client.embed.mockImplementation(async () => { const s = store.getState(); seen.push([s.size.notes - s.waiting, s.size.notes]); return { pieces: 'aa', gist: 'bb' }; });
    await store.getState().pass(always);
    expect(seen).toEqual([[0, 3], [1, 3], [2, 3]]);
  });

  it('reads a note written during a long first reading soon, not after all the others', async () => {
    const notes: Record<string, NoteText> = Object.fromEntries(Array.from({ length: 120 }, (_, i) => [`n${i}`, note(`N${i}`, 1)]));
    const { store, client } = setup(notes);
    await store.getState().init();
    const read: string[] = [];
    client.embed.mockImplementation(async (_, gist) => {
      read.push(gist!);
      if (read.length === 10) { const old = { ...notes }; Object.keys(notes).forEach((id) => delete notes[id]); Object.assign(notes, { fresh: note('Fresh', 1) }, old); }
      return { pieces: 'aa', gist: 'bb' };
    });
    await store.getState().pass(always);
    expect(read).toHaveLength(121);
    expect(read.indexOf('Fresh')).toBe(50);
    expect(store.getState().waiting).toBe(0);
  });

  it('a note with only a title is found by it; an empty one is kept as read without the model', async () => {
    const { store, client, kept } = setup({ a: note('Sara and Milo', 0), b: note('', 0) });
    await store.getState().init();
    await store.getState().pass(always);
    expect(client.embed.mock.calls).toEqual([[[{ title: 'Sara and Milo', text: 'Sara and Milo' }], 'Sara and Milo']]);
    expect(kept.get('b')).toMatchObject({ gist: '', pieces: '' });
  });

  it('does nothing until the model is there, and starts once it is', async () => {
    const { store, client, tell } = setup({ a: note('Offsite', 1) }, { state: 'missing', bytes: 350, have: 0 });
    await store.getState().init();
    await store.getState().pass(always);
    expect(await store.getState().near('retreat', 5)).toBeNull();
    expect(client.embed).not.toHaveBeenCalled();
    expect(client.search).not.toHaveBeenCalled();
    tell(READY);
    await store.getState().pass(always);
    expect(client.embed).toHaveBeenCalledTimes(1);
  });

  it('stops between a few pieces when the person types, and keeps no half-read note', async () => {
    const { store, client, kept } = setup({ a: note('Long meeting', 70) });
    await store.getState().init();
    await store.getState().pass(() => client.embed.mock.calls.length < 2);
    expect(client.embed).toHaveBeenCalledTimes(2);
    expect(kept.size).toBe(0);
    expect(store.getState().waiting).toBe(1);
  });

  it('waits when a recording, a dictation or the writing model needs the computer', async () => {
    const { store, client, kept } = setup({ a: note('Offsite', 1), b: note('Garden', 1) });
    await store.getState().init();
    client.embed.mockRejectedValueOnce('busy');
    await store.getState().pass(always);
    expect(client.embed).toHaveBeenCalledTimes(1);
    await store.getState().pass(always);
    expect(kept.size).toBe(2);
  });

  it('sets a note the model cannot take aside and goes on', async () => {
    const { store, client, kept } = setup({ a: note('Odd', 1), b: note('Garden', 1) });
    await store.getState().init();
    client.embed.mockRejectedValueOnce('The search model said HTTP 500');
    await store.getState().pass(always);
    await store.getState().pass(always);
    expect([...kept.keys()]).toEqual(['b']);
    expect(client.embed).toHaveBeenCalledTimes(2);
  });

  it('rests when it is the model that fails, then tries the same notes again', async () => {
    vi.useFakeTimers();
    const { store, client, kept } = setup({ a: note('A', 1), b: note('B', 1), c: note('C', 1), d: note('D', 1) });
    await store.getState().init();
    client.embed.mockRejectedValueOnce('gone').mockRejectedValueOnce('gone').mockRejectedValueOnce('gone');
    await store.getState().pass(always);
    await store.getState().pass(always);
    expect(client.embed).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(10 * 60_000);
    await store.getState().pass(always);
    expect(kept.size).toBe(4);
  });

  it('a search that fails is no error: it says the meaning was not looked at, and the words are left', async () => {
    const { store, client } = setup({});
    await store.getState().init();
    client.search.mockRejectedValueOnce(new Error('did not answer'));
    expect(await store.getState().near('retreat', 5)).toBeNull();
    expect(await store.getState().near('retreat', 5)).toHaveLength(1);
    client.alike.mockRejectedValueOnce(new Error('did not answer'));
    expect(await store.getState().alike('a', 5)).toEqual([]);
    expect(store.getState().error).toBeNull();
  });

  it('Read again empties the index and stops the pass at work', async () => {
    const { store, client, kept } = setup({ a: note('Offsite', 1), b: note('Garden', 1) });
    await store.getState().init();
    client.embed.mockImplementationOnce(async () => { await store.getState().rebuild(); return { pieces: 'aa', gist: 'bb' }; });
    await store.getState().pass(always);
    expect(kept.size).toBe(0);
    expect(store.getState().waiting).toBe(2);
    await store.getState().pass(always);
    expect(kept.size).toBe(2);
  });

  it('Remove deletes the model and the index, and says why when it could not', async () => {
    const { store, client, kept } = setup({ a: note('Offsite', 1) });
    await store.getState().init();
    await store.getState().pass(always);
    client.remove.mockRejectedValueOnce(new Error('The disk is read-only'));
    await store.getState().remove();
    expect(store.getState().error).toBe('The disk is read-only');
    client.model.mockResolvedValue({ state: 'missing', bytes: 350, have: 0 });
    await store.getState().remove();
    expect(kept.size).toBe(0);
    expect(store.getState()).toMatchObject({ error: null, size: { bytes: 0 }, model: { state: 'missing' } });
  });
});
