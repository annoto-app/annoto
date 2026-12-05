import { useCallback, useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent, type ReactElement } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { listen } from '@tauri-apps/api/event';
import { AUDIO_BARS, analyseAudio, blobToBase64, imageMimeFromBytes } from '../lib/media/media';
import { useRecorder } from '../components/doc-editor/media/useRecorder';
import type { Dest, LauncherHit, LauncherReply } from '../lib/launcher/bridge';
import { launcherItems, type Command, type Item } from './items';
import { request } from './client';
import { RecordingField, ResultList, SearchField, Tools } from './parts';

const SEARCH_DEBOUNCE_MS = 120;
const TOOLS = launcherItems('', []);
const MIC_DENIED = "Annoto can't use the microphone: allow it in System Settings → Privacy & Security → Microphone";
const isMac = navigator.userAgent.includes('Mac');

function stamp(what: string): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${what} ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function Launcher(): ReactElement {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<LauncherHit[]>([]);
  const [selected, setSelected] = useState(0);
  const [dest, setDest] = useState<Dest>('inbox');
  const [status, setStatus] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  /** A screenshot selection owns the focus: don't hide on blur. */
  const busy = useRef(false);
  const recorder = useRecorder();
  const items = launcherItems(q, hits);

  const reset = useCallback(() => { setQ(''); setHits([]); setSelected(0); setStatus(null); }, []);

  /** Closing always starts the next opening fresh (query, selection, message). */
  const hide = useCallback(() => {
    busy.current = false;
    reset();
    void invoke('launcher_hide');
  }, [reset]);

  /** Hand an action to Annoto. Step aside right away; come back only to show a failure. */
  const send = useCallback(async (pending: Promise<LauncherReply>) => {
    hide();
    const reply = await pending;
    if ('error' in reply) {
      setStatus(reply.error);
      void invoke('launcher_show');
    }
  }, [hide]);

  const sendMedia = useCallback(async (kind: 'image' | 'audio', blob: Blob, name: string, extra: { duration?: number; peaks?: number[] } = {}) => {
    const data = await blobToBase64(blob);
    await send(request({ op: 'media', dest, kind, name, mime: blob.type, data, ...extra }));
  }, [dest, send]);

  const fail = useCallback((e: unknown) => {
    busy.current = false;
    // getUserMedia's own wording ("not allowed by the user agent…") means nothing to a person.
    const micDenied = e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'NotFoundError');
    setStatus(micDenied ? MIC_DENIED : e instanceof Error ? e.message : String(e));
    void invoke('launcher_show');
  }, []);

  useEffect(() => {
    const id = setTimeout(() => {
      void request({ op: 'search', q }).then((r) => { if ('results' in r) setHits(r.results); });
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [q]);

  const recording = recorder.recording;
  useEffect(() => {
    // Rust forwards the panel's native become/resign-key (tao's focus events misreport it).
    const onKey = (focused: boolean) => {
      if (focused) inputRef.current?.focus();
      else if (!busy.current && !recording) hide();
    };
    const unlisten = isMac
      ? listen<boolean>('launcher://key', ({ payload }) => onKey(payload))
      : getCurrentWindow().onFocusChanged(({ payload }) => onKey(payload));
    return () => { void unlisten.then((f) => f()); };
  }, [hide, recording]);

  useEffect(() => {
    // The native glass is the window itself: keep it hugging the content.
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => { void invoke('launcher_fit', { height: Math.ceil(el.getBoundingClientRect().height) }); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    // Annoto may override the system theme; the vibrancy should follow the same choice.
    const theme = document.documentElement.dataset.theme;
    if (theme === 'light' || theme === 'dark') void getCurrentWindow().setTheme(theme).catch(() => {});
  }, []);

  async function runCommand(command: Command): Promise<void> {
    switch (command) {
      case 'screenshot': {
        busy.current = true;
        const png = await invoke<ArrayBuffer>('launcher_screenshot');
        busy.current = false;
        if (png.byteLength) await sendMedia('image', new Blob([png], { type: 'image/png' }), stamp('Screenshot'));
        return;
      }
      case 'clipboard': {
        const bytes = new Uint8Array(await invoke<ArrayBuffer>('launcher_clipboard_image'));
        const mime = imageMimeFromBytes(bytes);
        if (mime) return sendMedia('image', new Blob([bytes], { type: mime }), stamp('Image'));
        setStatus('No image on the clipboard');
        return;
      }
      case 'record':
        if (recording) return stopRecording(); // the mic button doubles as stop & save
        await recorder.start();
        setStatus(null);
        return;
    }
  }

  function run(item: Item | undefined): void {
    if (!item) return;
    const done = (p: Promise<unknown>) => void p.catch(fail);
    if (item.kind === 'capture') done(send(request({ op: 'capture', dest, text: item.text })));
    else if (item.kind === 'link') done(send(request({ op: 'link', dest, url: item.url })));
    else if (item.kind === 'open') done(send(request({ op: 'open', objectId: item.hit.objectId })));
    else done(runCommand(item.command));
  }

  async function stopRecording(): Promise<void> {
    const elapsed = recorder.elapsed;
    const blob = await recorder.stop();
    const { duration, peaks } = await analyseAudio(blob, elapsed);
    await sendMedia('audio', blob, stamp('Audio note'), { duration, peaks: peaks ?? Array(AUDIO_BARS).fill(0.3) });
  }

  const toggleDest = () => setDest((d) => (d === 'inbox' ? 'today' : 'inbox'));

  // While recording the field is swapped for the meter, so ↵ / esc are heard on the window.
  const stopRef = useRef(stopRecording);
  useEffect(() => { stopRef.current = stopRecording; });
  useEffect(() => {
    if (!recording) return;
    const onRecKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Enter') void stopRef.current().catch(fail);
      else if (e.key === 'Escape') { recorder.cancel(); setStatus('Recording discarded'); } else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onRecKey);
    return () => window.removeEventListener('keydown', onRecKey);
  }, [recording, recorder, fail]);

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>): void {
    const n = Math.max(items.length, 1);
    // Tiles sit in a row, so ←→ move too; in the field they'd only move the caret past nothing.
    const sideways = !q && (e.key === 'ArrowRight' || e.key === 'ArrowLeft');
    if (e.key === 'ArrowDown' || (sideways && e.key === 'ArrowRight')) setSelected((s) => (s + 1) % n);
    else if (e.key === 'ArrowUp' || (sideways && e.key === 'ArrowLeft')) setSelected((s) => (s + n - 1) % n);
    else if (e.key === 'Tab') toggleDest();
    else if (e.key === 'Escape') hide();
    else if (e.key === 'Enter') run(items[Math.min(selected, items.length - 1)]);
    else return;
    e.preventDefault();
  }

  function onPaste(e: ClipboardEvent<HTMLInputElement>): void {
    const image = [...e.clipboardData.files].find((f) => f.type.startsWith('image/'));
    if (!image) return;
    e.preventDefault();
    void sendMedia('image', image, stamp('Image')).catch(fail);
  }

  const typing = q.trim() !== '';
  return (
    <div ref={rootRef} className="lx" role="dialog" aria-label="Quick actions">
      <div className="lx-top">
        {recording
          ? <RecordingField elapsed={recorder.elapsed} levels={recorder.levels} dest={dest} />
          : <SearchField inputRef={inputRef} q={q} dest={dest} onKeyDown={onKeyDown} onPaste={onPaste} onToggleDest={toggleDest}
              onQuery={(v) => { setQ(v); setSelected(0); setStatus(null); }} />}
        <Tools items={TOOLS} selected={selected} hidden={typing && !recording} recording={recording} onRun={run} />
      </div>
      {status && <div className="lx-status" role="status">{status}</div>}
      {typing && !recording && items.length > 0 && (
        <ResultList items={items} selected={selected} dest={dest} onHover={setSelected} onRun={run} />
      )}
    </div>
  );
}
