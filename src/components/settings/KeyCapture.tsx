import { useEffect, useRef, useState, type ReactElement } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { RotateCcw } from 'lucide-react';
import { ACTIONS, comboOf, defaultKeys, FN, heldParts, isDefault, setKeys, useKeymap, validate, type ActionId } from '../../lib/keymap/keymap';
import { applyLauncherKeys, suspendLauncherKeys } from '../../lib/keymap/launcherKeys';
import { onFnKey } from '../../lib/keymap/fnKey';
import { canType, moveAnywhereKeys, suspendAnywhereKeys } from '../../lib/dictation/anywhere';
import { SettingRow } from './SettingRow';
import { isMac, shortcutLabel, shortcutParts } from './keys';

const FLASH_MS = 700;
/** macOS gives a tap of fn its own job (emoji, input source) unless told not to. */
const FN_HINT = 'If fn also opens emoji or switches the input source: System Settings › Keyboard › “Press 🌐 key to” › Do Nothing';
const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Sets `id`'s combo; a system-wide one (the launcher, dictation in any app) moves first, which another app may hold. */
async function choose(id: ActionId, combo: string | null): Promise<void> {
  if (id === 'launcher') await applyLauncherKeys(combo ?? defaultKeys(id));
  if (id === 'dictate') await moveAnywhereKeys(combo ?? defaultKeys(id));
  setKeys(id, combo);
  // fn in other apps is heard only with Accessibility allowed: the system asks once.
  if (id === 'launcher' && combo === FN) void canType(true).catch(() => {});
}

/** A system-wide shortcut lets go of its keys while the field listens, so pressing them reaches the page. */
function suspend(id: ActionId, suspended: boolean): Promise<void> {
  if (id === 'launcher') return suspendLauncherKeys(suspended);
  if (id === 'dictate') return suspendAnywhereKeys(suspended);
  return Promise.resolve();
}

/** A refused combo shakes the field (not with reduced motion; not where there is no WAAPI). */
function shake(el: HTMLElement | null): void {
  if (!el?.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  el.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(4px)' }, { transform: 'translateX(-2px)' }, { transform: 'translateX(0)' }], { duration: 260, easing: 'ease-out' });
}

/**
 * One changeable shortcut, as a field of keycaps. Click it and press the new keys: the
 * modifiers show as they are held, a clash or a reserved combo says why (and the field keeps
 * listening), a good one is saved with a short flash. Esc or a click elsewhere keeps the old.
 */
export function KeyCapture({ id, about }: { id: ActionId; about?: string }): ReactElement {
  const keysOf = useKeymap();
  const label = ACTIONS.find((a) => a.id === id)!.label;
  const ref = useRef<HTMLButtonElement>(null);
  const [listening, setListening] = useState(false);
  const [held, setHeld] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const parts = shortcutParts(id, keysOf(id));

  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(false), FLASH_MS);
    return () => clearTimeout(t);
  }, [saved]);

  // While listening, the whole window's keys are the field's. A clicked button gets no focus in
  // WebKit (the macOS webview), so a listener on the field alone would hear nothing; capturing at
  // the window also keeps the keys from running what they run now (the app listens on window).
  useEffect(() => {
    if (!listening) return;
    // Dictation's held shortcut stands aside while the keys are the field's.
    document.documentElement.dataset.keyCapture = id;
    const stop = () => {
      setListening(false); setHeld([]);
      suspend(id, false).catch((e: unknown) => setError(message(e)));
    };
    const take = (combo: string) => {
      const why = validate(id, combo);
      if (why) { setError(`${shortcutLabel(id, combo)}: ${why}`); shake(ref.current); return; }
      choose(id, combo).then(
        () => { setError(null); setSaved(true); stop(); },
        (err: unknown) => { setError(message(err)); shake(ref.current); },
      );
    };
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') { setError(null); stop(); return; }
      const combo = comboOf(e);
      if (!combo) { setHeld(heldParts(e, isMac())); return; }
      take(combo);
    };
    // fn on its own never reaches the page (WebKit drops it): AppKit tells, let go with no other key.
    const fnOff = isTauri() && isMac() ? onFnKey(({ state }) => {
      if (state === 'down') setHeld(['fn']);
      else if (state === 'cancel') setHeld([]);
      else take(FN);
    }) : null;
    const onKeyUp = (e: KeyboardEvent) => { e.stopPropagation(); setHeld(heldParts(e, isMac())); };
    const onPointerDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) { setError(null); stop(); }
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('pointerdown', onPointerDown, true);
      void fnOff?.then((off) => off());
      delete document.documentElement.dataset.keyCapture;
    };
  }, [listening, id]);

  // Leaving the page mid-listen gives the launcher its keys back.
  const listeningRef = useRef(false);
  useEffect(() => { listeningRef.current = listening; }, [listening]);
  useEffect(() => () => { if (listeningRef.current) void suspend(id, false).catch(() => {}); }, [id]);

  function toggle() {
    if (listening) {
      setListening(false); setHeld([]);
      suspend(id, false).catch((e: unknown) => setError(message(e)));
      return;
    }
    setListening(true); setHeld([]); setError(null);
    suspend(id, true).catch((e: unknown) => setError(message(e)));
  }

  function reset() {
    setError(null);
    choose(id, null).then(() => setSaved(true), (err: unknown) => setError(message(err)));
  }

  const cls = ['hotkey', listening && 'hotkey--on', error && 'hotkey--error', saved && 'hotkey--saved'].filter(Boolean).join(' ');
  const line = error ? <span className="hotkey__error" role="alert">{error}</span> : keysOf(id) === FN ? [about, FN_HINT].filter(Boolean).join('. ') : about;

  return (
    <SettingRow name={label} about={line}>
      <span className="hotkey-wrap">
        {isDefault(id) || listening ? null : (
          <button type="button" className="hotkey__reset" aria-label={`Reset ${label} to ${shortcutLabel(id, defaultKeys(id))}`}
            data-tooltip={`Back to ${shortcutLabel(id, defaultKeys(id))}`} onClick={reset}>
            <RotateCcw size={13} aria-hidden="true" />
          </button>
        )}
        <button ref={ref} type="button" className={cls}
          aria-label={listening ? `${label}: listening for the new shortcut, Esc to cancel` : `${label}: ${shortcutLabel(id, keysOf(id))}. Change`}
          onClick={toggle}>
          {listening
            ? (held.length ? <>{held.map((k) => <kbd key={k}>{k}</kbd>)}<span className="hotkey__caret" aria-hidden="true" /></> : <span className="hotkey__ph">Type shortcut</span>)
            : parts.map((k, i) => <kbd key={`${k}${i}`}>{k}</kbd>)}
        </button>
      </span>
    </SettingRow>
  );
}
