import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Occurrence } from '../../lib/calendar/types';

const recorder = { supported: true, status: 'idle', noteId: null as string | null, start: vi.fn(async (_id: string) => {}) };
const note = vi.fn(async (): Promise<string> => 'n1');
const openTarget = vi.fn();
const openExternal = vi.fn();
vi.mock('../../lib/openExternal', () => ({ openExternal: (url: string) => openExternal(url) }));
vi.mock('../../lib/calendar/meetingNotes', () => ({ openOrCreateMeetingNote: () => note(), selfAddresses: () => [] }));
vi.mock('../../stores/CalendarContext', () => ({ useCalendarStoreApi: () => ({ getState: () => ({ calendars: [] }) }) }));
vi.mock('../../stores/WorkspaceContext', () => ({ useWorkspaceStoreApi: () => ({ setState: () => {} }) }));
vi.mock('../../stores/NavContext', () => ({ useNav: () => ({ openTarget }) }));
vi.mock('../../stores/ListenContext', () => ({
  useListenStoreApi: () => ({ getState: () => recorder }),
  useListenSelector: (pick: (s: typeof recorder) => unknown) => pick(recorder),
}));

const { useMeetingActions } = await import('./useMeetingActions');
const occ = { key: 'e1', title: 'Design sync', videoUrl: 'https://meet.google.com/abc-defg-hij', end: '2026-10-19T10:30:00Z' } as Occurrence;
const join = () => renderHook(() => useMeetingActions('2026-10-19')).result.current.join(occ);

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(recorder, { supported: true, status: 'idle', noteId: null });
  recorder.start.mockImplementation(async (id) => { Object.assign(recorder, { status: 'recording', noteId: id }); });
});

describe('join', () => {
  it('opens the call and records into the note', async () => {
    expect(await join()).toBe(true);
    expect(openExternal).toHaveBeenCalledWith(occ.videoUrl);
    expect(openTarget).toHaveBeenCalledWith({ kind: 'object', objectId: 'n1' });
  });

  it('is all it can be where nothing records', async () => {
    recorder.supported = false;
    expect(await join()).toBe(true);
    expect(note).not.toHaveBeenCalled();
  });

  it('says that nothing records: the recorder failed, another meeting has it, or there is no note', async () => {
    recorder.start.mockImplementation(async () => {});
    expect(await join()).toBe(false);
    Object.assign(recorder, { status: 'recording', noteId: 'other' });
    expect(await join()).toBe(false);
    note.mockRejectedValueOnce(new Error('The disk is full'));
    expect(await join()).toBe(false);
    expect(openExternal).toHaveBeenCalledTimes(3);
  });
});
