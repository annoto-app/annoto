import { useEffect } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { appTarget, fnDictation, HUD_ACTION, onAnywhereEscape, onAnywhereKey, sendHud, showHud } from '../../lib/dictation/anywhere';
import { onFnKey } from '../../lib/keymap/fnKey';
import { focusedTarget } from '../../lib/dictation/targets';
import { pillView, type DictationState, type DictationStore, type DictationTarget } from '../../stores/useDictationStore';

/** The floating panel shows while a dictation goes to another app, and while what came of it is said. */
const inPanel = (s: DictationState): boolean => s.away && (s.phase !== 'idle' || Boolean(s.error || s.notice || s.leftover));

/**
 * Dictation in any app (Settings › Dictation): the system-wide shortcut's presses arrive here.
 * In Annoto the text goes to the caret as usual; elsewhere to the app in front, with the pill
 * mirrored to the floating panel, which sends back Cancel and Dismiss. fn as the dictate key
 * (macOS) arrives the same way, in Annoto too: the page never sees it.
 */
export function useAnywhere(store: DictationStore, fallback: () => DictationTarget): void {
  useEffect(() => {
    if (!isTauri()) return;
    const offs = [
      onAnywhereKey(({ pressed, inAnnoto, app }) => {
        const s = store.getState();
        if (!pressed) s.release();
        else s.press(inAnnoto ? (focusedTarget() ?? fallback()) : appTarget(app));
      }),
      onFnKey(fnDictation(store, fallback)),
      onAnywhereEscape(() => store.getState().cancel()),
      listen<{ action: 'cancel' | 'dismiss' }>(HUD_ACTION, (e) => {
        const s = store.getState();
        if (e.payload.action === 'cancel') s.cancel();
        else s.dismiss();
      }),
    ];
    let shown = false;
    const unsubscribe = store.subscribe((s) => {
      const visible = inPanel(s);
      if (visible) void sendHud(pillView(s));
      if (visible !== shown) {
        shown = visible;
        void showHud(visible);
      }
    });
    return () => {
      unsubscribe();
      offs.forEach((off) => void off.then((stop) => stop()));
    };
  }, [store, fallback]);
}
