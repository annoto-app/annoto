import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type { DictationClient, DictationLine } from '../../lib/dictation/client';
import { createDictationStore, type DictationTarget } from '../../stores/useDictationStore';

const invoke = vi.fn(async (cmd: string, _args?: unknown): Promise<unknown> => (cmd === 'dictation_paste' ? 'pasted' : undefined));
const handlers = new Map<string, (e: { payload: unknown }) => void>();
const emitTo = vi.fn(async () => {});
vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke: (cmd: string, args?: unknown) => invoke(cmd, args) }));
vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn(async (name: string, cb: (e: { payload: unknown }) => void) => { handlers.set(name, cb); return () => handlers.delete(name); }),
  emitTo: (...a: unknown[]) => emitTo(...(a as [])),
}));

const { useAnywhere } = await import('./useAnywhere');
const flush = () => new Promise((r) => setTimeout(r, 0));
const fire = async (name: string, payload: unknown = null) => { await act(async () => { handlers.get(name)?.({ payload }); await flush(); }); };

function setup() {
  let line: ((l: DictationLine) => void) | null = null;
  const client: DictationClient = {
    start: async () => 1, stop: async () => {}, cancel: vi.fn(async () => {}),
    tidy: async (t) => ({ text: `${t}.`, note: null }), edit: async (t) => t,
    onLine: async (cb) => { line = cb; return () => {}; },
  };
  let now = 0;
  const store = createDictationStore(client, { now: () => now, after: () => () => {} });
  void store.getState().init();
  const inbox: DictationTarget = { before: '', selection: '', insert: () => true };
  renderHook(() => useAnywhere(store, () => inbox));
  const emit = async (l: Record<string, unknown>) => { await act(async () => { line?.({ session: 1, ...l } as DictationLine); await flush(); await flush(); }); };
  return { store, client, emit, later: (ms: number) => { now += ms; } };
}

describe('useAnywhere', () => {
  it('held in another app: the panel shows the pill, and the text is pasted there', async () => {
    const s = setup();
    await act(flush);
    await fire('dictation://anywhere', { pressed: true, inAnnoto: false, app: { id: 'com.tinyspeck.slackmacgap', name: 'Slack' } });
    expect(s.store.getState()).toMatchObject({ phase: 'starting', away: true });
    expect(invoke).toHaveBeenCalledWith('dictation_hud', { visible: true });
    await s.emit({ type: 'started' });
    await s.emit({ type: 'text', final: true, text: 'see you soon' });
    expect(emitTo).toHaveBeenLastCalledWith('dictation-hud', 'dictation://hud-state', expect.objectContaining({ phase: 'listening' }));
    s.later(1_000);
    await fire('dictation://anywhere', { pressed: false, inAnnoto: false, app: null });
    await s.emit({ type: 'stopped', seconds: 1 });
    expect(invoke).toHaveBeenCalledWith('dictation_paste', { text: 'see you soon.' });
    expect(s.store.getState().phase).toBe('idle');
    expect(invoke).toHaveBeenLastCalledWith('dictation_hud', { visible: false });
  });

  it('in Annoto it is the usual dictation, and Esc from the panel cancels', async () => {
    const s = setup();
    await act(flush);
    await fire('dictation://anywhere', { pressed: true, inAnnoto: true, app: null });
    expect(s.store.getState()).toMatchObject({ phase: 'starting', away: false });
    await fire('dictation://escape');
    expect(s.store.getState().phase).toBe('idle');
    expect(s.client.cancel).toHaveBeenCalled();
  });
});
