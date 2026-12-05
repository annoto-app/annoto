import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { FN, keysFor } from './keymap';
import type { FrontApp } from '../dictation/anywhere';

/**
 * fn on its own (src-tauri/src/fn_key.rs, macOS): 'down', 'up' when let go with no other key,
 * 'cancel' when another key joined it (fn+← is Home, fn+F is full screen). In another app it
 * only arrives with Accessibility allowed.
 */
export interface FnKey {
  state: 'down' | 'up' | 'cancel';
  /** Annoto's main window had the keyboard. */
  inAnnoto: boolean;
  app: FrontApp | null;
}

export const onFnKey = (cb: (key: FnKey) => void) => listen<FnKey>('keys://fn', (e) => cb(e.payload));

/** Settings › Keyboard is listening for new keys: fn is the field's. */
export const capturingKeys = (): boolean => Boolean(document.documentElement.dataset.keyCapture);

/** fn as the launcher's key: a tap opens or closes it, from any app. */
export const watchFnLauncher = () => onFnKey(({ state }) => {
  if (state === 'up' && keysFor('launcher') === FN && !capturingKeys()) void invoke('launcher_toggle');
});
