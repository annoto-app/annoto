import { useEffect, useRef, useState, type ReactElement } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { emitTo, listen } from '@tauri-apps/api/event';
import { DictationPill } from '../components/dictation/DictationPill';
import { shortcutLabel } from '../components/settings/keys';
import { HUD_ACTION, HUD_STATE } from '../lib/dictation/anywhere';
import type { PillView } from '../stores/useDictationStore';

/** Dictation's floating panel over other apps (src-tauri/src/anywhere.rs): the main window's pill, mirrored. */
export function Hud(): ReactElement {
  const [view, setView] = useState<PillView | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const off = listen<PillView>(HUD_STATE, (e) => setView(e.payload));
    return () => void off.then((stop) => stop());
  }, []);
  // The panel hugs the pill (its size changes with the label and with a message).
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => void invoke('dictation_hud_fit', { width: el.offsetWidth, height: el.offsetHeight });
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const act = (action: 'cancel' | 'dismiss') => void emitTo('main', HUD_ACTION, { action });
  return (
    <div ref={ref} className="dictation-hud">
      {view ? <DictationPill view={view} shortcut={shortcutLabel('dictate')} onCancel={() => act('cancel')} onDismiss={() => act('dismiss')} /> : null}
    </div>
  );
}
