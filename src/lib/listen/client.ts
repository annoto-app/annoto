import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { CheckLine, ListenClient, ListenEvent } from './types';

/** The recorder through the app's Rust side (src-tauri/src/listen.rs). */
export const tauriListenClient: ListenClient = {
  check: () => invoke('listen_check'),
  start: () => invoke('listen_start'),
  stop: () => invoke('listen_stop'),
  status: () => invoke('listen_status'),
  audio: (path) => invoke('listen_audio', { path }),
  onEvent: (cb) => listen<ListenEvent>('listen', (e) => cb(e.payload)),
  retryModel: () => invoke('listen_model_retry'),
  resetMic: () => invoke('listen_reset_mic'),
  checkAudio: (sources, seconds) => invoke('listen_check_audio', { sources, seconds }),
  onCheck: (cb) => listen<CheckLine>('listen-check', (e) => cb(e.payload)),
  summaryPart: (transcript) => invoke('listen_summary_part', { transcript }),
  summaryWhole: (parts) => invoke('listen_summary_whole', { parts }),
};

// ponytail: the recorder is the desktop app's Rust side; the self-hosted web build has none yet.
const desktopOnly = (): Promise<never> => Promise.reject(new Error('Meeting recording works in the desktop app for now'));
const nothingToStopListening = async () => () => {};

/** Meeting recording in the web build: not supported, and no Tauri call is ever made (P2-R23). */
export const webListenClient: ListenClient = {
  check: async () => ({
    supported: false,
    model: { state: 'unavailable' },
    summaryModel: { state: 'unavailable' },
    permissions: { mic: 'none', call: 'none' },
  }),
  start: desktopOnly,
  stop: async () => {},
  status: async () => ({ running: false }),
  audio: desktopOnly,
  onEvent: nothingToStopListening,
  retryModel: desktopOnly,
  resetMic: desktopOnly,
  checkAudio: desktopOnly,
  onCheck: nothingToStopListening,
  summaryPart: desktopOnly,
  summaryWhole: desktopOnly,
};
