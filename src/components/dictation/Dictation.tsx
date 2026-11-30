import { useCallback, useEffect, type ReactElement } from 'react';
import type { Editor } from '@tiptap/react';
import { useShallow } from 'zustand/react/shallow';
import { keysFor, matches } from '../../lib/keymap/keymap';
import { DICTATE_EVENT, editorTarget, focusedTarget, inboxTarget } from '../../lib/dictation/targets';
import { shortcutLabel } from '../settings/keys';
import { useDictationSelector, useDictationStoreApi } from '../../stores/DictationContext';
import { useWorkspaceStoreApi } from '../../stores/WorkspaceContext';
import { pillView, type DictationStore, type DictationTarget } from '../../stores/useDictationStore';
import { DictationPill } from './DictationPill';
import { useAnywhere } from './useAnywhere';

/** A notice (text put in as heard) goes away by itself after this long; an error stays. */
const NOTICE_MS = 6_000;
const MODIFIER = /^(Meta|Control|Alt|Shift|OS)(Left|Right)?$/;

/**
 * The shortcut held to talk (Settings › Keyboard), Esc to drop. Listens at the window, in the
 * capture phase: WKWebView gives no focus to a clicked button, and Esc must not also close a menu.
 * The text goes where the caret is — a note, a text field — or, with no caret, to the Inbox.
 */
function useDictationKeys(store: DictationStore, fallback: () => DictationTarget): void {
  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      // Settings › Keyboard is listening for a new shortcut: the keys are its.
      if (document.documentElement.dataset.keyCapture) return;
      const s = store.getState();
      if (e.key === 'Escape' && s.phase !== 'idle') {
        e.preventDefault();
        e.stopPropagation();
        s.cancel();
        return;
      }
      if (!matches(e, keysFor('dictate'))) return;
      e.preventDefault();
      if (!e.repeat) s.press(focusedTarget() ?? fallback());
    };
    // With ⌘ down, macOS sends no keyup for the other key: letting go of any modifier ends it too.
    const onUp = (e: KeyboardEvent) => {
      if (e.code === keysFor('dictate').split('+').pop() || MODIFIER.test(e.code) || MODIFIER.test(e.key)) store.getState().release();
    };
    // Keys let go in another window never come back as keyup.
    const onBlur = () => store.getState().release();
    const onAsk = (e: Event) => {
      const editable = (e.target as Element | null)?.closest?.('.ProseMirror') as (HTMLElement & { editor?: Editor }) | null;
      const target = editable?.editor ? editorTarget(editable.editor) : undefined;
      if (target) store.getState().toggle(target);
    };
    window.addEventListener('keydown', onDown, true);
    window.addEventListener('keyup', onUp, true);
    window.addEventListener('blur', onBlur);
    window.addEventListener(DICTATE_EVENT, onAsk);
    return () => {
      window.removeEventListener('keydown', onDown, true);
      window.removeEventListener('keyup', onUp, true);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener(DICTATE_EVENT, onAsk);
    };
  }, [store, fallback]);
}

/** Dictation's floating indicator in Annoto's window: listening, writing, or what went wrong. Mounted once, in the shell. */
export function Dictation(): ReactElement | null {
  const store = useDictationStoreApi();
  const workspace = useWorkspaceStoreApi();
  const fallback = useCallback(() => inboxTarget((title, page) => workspace.getState().captureBlock('inbox', title, page)), [workspace]);
  useDictationKeys(store, fallback);
  useAnywhere(store, fallback);
  const view = useDictationSelector(useShallow(pillView));
  const away = useDictationSelector((s) => s.away);
  const { cancel, dismiss } = store.getState();

  useEffect(() => {
    if (!view.notice || view.error) return;
    const t = setTimeout(dismiss, NOTICE_MS);
    return () => clearTimeout(t);
  }, [view.notice, view.error, dismiss]);

  // Going to another app: the floating panel over it shows the pill (useAnywhere).
  if (away) return null;
  return <DictationPill view={view} shortcut={shortcutLabel('dictate')} onCancel={cancel} onDismiss={dismiss} />;
}
