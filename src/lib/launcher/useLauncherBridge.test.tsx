import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkspaceStore } from '../../stores/useWorkspaceStore';
import type { Occurrence } from '../calendar/types';

let ask: (payload: string) => Promise<void> = async () => {};
const replies: unknown[] = [];
vi.mock('@tauri-apps/api/event', () => ({
  listen: async (_: string, cb: (e: { payload: string }) => Promise<void>) => { ask = (payload) => cb({ payload }); return () => {}; },
  emitTo: async (_to: string, _name: string, reply: unknown) => { replies.push(reply); },
}));
const setFocus = vi.fn(async () => {});
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ unminimize: async () => {}, show: async () => {}, setFocus }) }));
const join = vi.fn(async (_occ: Occurrence, _day?: string) => true);
const openNotes = vi.fn(async () => {});
vi.mock('../../components/meeting/useMeetingActions', () => ({ useMeetingActions: () => ({ join, openNotes }) }));
const days = { '2026-10-19': [{ key: 'e1', title: 'Design sync' }] };
vi.mock('../../stores/CalendarContext', () => ({ useCalendarStoreApi: () => ({ getState: () => ({ days, calendars: [] }) }) }));

const { useLauncherBridge } = await import('./useLauncherBridge');
const openTarget = vi.fn();
const store = { getState: () => ({}) } as unknown as WorkspaceStore;
function Host() { useLauncherBridge(store, openTarget); return null; }

const send = async (req: object) => { await act(() => ask(JSON.stringify({ id: 1, ...req }))); return replies.at(-1); };
const event = (act: 'join' | 'notes', key = 'e1') => send({ op: 'event', act, day: '2026-10-19', key });

beforeEach(async () => {
  vi.stubGlobal('__TAURI_INTERNALS__', {});
  vi.clearAllMocks();
  replies.length = 0;
  render(<Host />);
  await act(async () => {});
});
afterEach(() => vi.unstubAllGlobals());

describe('useLauncherBridge', () => {
  it('Join leaves the screen to the call', async () => {
    expect(await event('join')).toEqual({ id: 1, ok: true });
    expect(join).toHaveBeenCalledWith(days['2026-10-19'][0], '2026-10-19');
    expect(setFocus).not.toHaveBeenCalled();
  });

  it('says so when the call opens but nothing records it', async () => {
    join.mockResolvedValueOnce(false);
    expect(await event('join')).toEqual({ id: 1, error: expect.stringMatching(/not being recorded/) });
  });

  it('notes and pages bring Annoto forward', async () => {
    await event('notes');
    expect(openNotes).toHaveBeenCalledTimes(1);
    expect(setFocus).toHaveBeenCalledTimes(1);
    await send({ op: 'open', target: { kind: 'inbox' } });
    expect(openTarget).toHaveBeenCalledWith({ kind: 'inbox' });
    expect(setFocus).toHaveBeenCalledTimes(2);
  });

  it('an event that left the calendar is said, not guessed', async () => {
    expect(await event('join', 'gone')).toEqual({ id: 1, error: 'This event is no longer in your calendar' });
    expect(join).not.toHaveBeenCalled();
  });
});
