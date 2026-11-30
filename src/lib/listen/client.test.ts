import { describe, expect, it, vi } from 'vitest';

// Every Tauri entry point throws, as it does in a browser without the desktop app's bridge.
const tauri = vi.hoisted(() => ({
  invoke: vi.fn(() => {
    throw new Error('window.__TAURI_INTERNALS__ is undefined');
  }),
  listen: vi.fn(() => {
    throw new Error('window.__TAURI_INTERNALS__ is undefined');
  }),
}));
vi.mock('@tauri-apps/api/core', () => ({ invoke: tauri.invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen: tauri.listen }));

import { createListenStore } from '../../stores/useListenStore';
import { webListenClient } from './client';

describe('web listen client (P2-R23)', () => {
  it('starts the recorder store on the web without one Tauri call: recording is not supported there', async () => {
    const store = createListenStore(webListenClient, {
      appendToNote: async () => {},
      saveAudio: async () => 'a1',
      setRecordingSummary: async () => {},
      now: () => new Date('2026-11-07T12:00:00Z'),
      storage: null,
    });

    await store.getState().init();
    store.getState().tick();

    expect(store.getState().supported).toBe(false);
    expect(tauri.invoke).not.toHaveBeenCalled();
    expect(tauri.listen).not.toHaveBeenCalled();
    await expect(webListenClient.start()).rejects.toThrow(/desktop app/);
  });
});
