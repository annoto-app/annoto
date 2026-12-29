import { useCallback, useEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent, type ReactElement } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { listen } from '@tauri-apps/api/event';
import { AUDIO_BARS, analyseAudio, blobToBase64, imageMimeFromBytes } from '../lib/media/media';
import { useRecorder } from '../components/doc-editor/media/useRecorder';
import type { Dest, LauncherHit, LauncherReply, LauncherStart } from '../lib/launcher/bridge';
import { eventAct } from '../lib/launcher/events';
import { isMac } from '../lib/keymap/keymap';
import { TOOLS, captureItem, homeSections, itemKey, resultSections, type Command, type Item } from './items';
import { request } from './client';
import { Foot, RecordingField, ResultList, SearchField } from './parts';

const SEARCH_DEBOUNCE_MS = 120;
const NOTHING_YET: LauncherStart = { events: [], recent: [] };
const MIC_DENIED = "Annoto can't use the microphone: allow it in System Settings → Privacy & Security → Microphone";

function stamp(what: string): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${what} ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function Launcher(): ReactElement {
  const [q, setQ] = useState('');
  /** What the last search found, and for which words; null until the first answer to a new query. */
  const [answer, setAnswer] = useState<{ q: string; hits: LauncherHit[] } | null>(null);
  /** From the main window at each opening. Kept in between, so the next one has something to show at once. */
  const [start, setStart] = useState(NOTHING_YET);
  const [now, setNow] = useState(() => new Date());
  /** The row the person moved to; null: the first one. */
  const [picked, setPicked] = useState<string | null>(null);
  const [dest, setDest] = useState<Dest>('inbox');
  const [status, setStatus] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  /** A screenshot selection owns the focus: don't hide on blur. */
  const busy = useRef(false);
  /** The words Enter was pressed on before their search answered: it runs when the rows are there. */
  const waiting = useRef<string | null>(null);
  const recorder = useRecorder();

  const typed = q.trim();
  // Until the first answer the opening list stays: the rows change once, not twice.
  const sections = useMemo(() => (typed && answer ? resultSections(q, answer.hits, start.events, now) : homeSections(start, now)), [typed, q, answer, start, now]);
  const items = useMemo(() => [...sections.flatMap((s) => s.items), ...(typed ? [] : TOOLS)], [sections, typed]);
  const selected = Math.max(0, items.findIndex((i) => itemKey(i) === picked));

  /** Until the first answer the rows under the typed words are still the opening ones: nothing to pick there. */
  const pick = (item: Item) => { if (!typed || answer) setPicked(itemKey(item)); };

  const setQuery = useCallback((v: string) => {
    if (v.trim() !== waiting.current) waiting.current = null; // that Enter was for other words
    setQ(v);
    setPicked(null);
    setStatus(null);
    if (!v.trim()) setAnswer(null);
  }, []);

  /** Closing always starts the next opening fresh (query, selection, message). */
  const hide = useCallback(() => {
    busy.current = false;
    setQuery('');
    void invoke('launcher_hide');
  }, [setQuery]);

  /** Hand an action to Annoto. Step aside right away; come back only to show a failure, with the words it was for. */
  const send = useCallback(async (pending: Promise<LauncherReply>, words = '') => {
    hide();
    const reply = await pending;
    if (!('error' in reply)) return;
    if (words && !inputRef.current?.value) setQuery(words);
    setStatus(reply.error);
    void invoke('launcher_show');
  }, [hide, setQuery]);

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

  const search = useCallback(async (words: string) => {
    const r = await request({ op: 'search', q: words });
    if (inputRef.current?.value.trim() !== words) return; // changed or closed meanwhile
    if ('results' in r) return setAnswer({ q: words, hits: r.results });
    // Not "nothing found": with no answer the next Enter asks again, instead of capturing a note's name.
    waiting.current = null;
    if ('error' in r) setStatus(r.error);
  }, []);
  useEffect(() => {
    if (!typed) return;
    const id = setTimeout(() => void search(typed), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [typed, search]);

  const loadStart = useCallback(() => {
    void request({ op: 'start' }).then((r) => {
      if ('start' in r) setStart(r.start);
      // The list of the last opening stays, and a search says it out loud.
      else if ('error' in r) console.warn('[annoto] nothing new for the launcher:', r.error);
    });
  }, []);
  useEffect(loadStart, [loadStart]);

  const recording = recorder.recording;
  useEffect(() => {
    // Rust forwards the panel's native become/resign-key (tao's focus events misreport it).
    const onKey = (focused: boolean) => {
      if (focused) {
        inputRef.current?.focus();
        setNow(new Date());
        loadStart();
      } else if (!busy.current && !recording) hide();
    };
    const unlisten = isMac()
      ? listen<boolean>('launcher://key', ({ payload }) => onKey(payload))
      : getCurrentWindow().onFocusChanged(({ payload }) => onKey(payload));
    return () => { void unlisten.then((f) => f()); };
  }, [hide, recording, loadStart]);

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
    switch (item.kind) {
      case 'capture': return done(send(request({ op: 'capture', dest, text: item.text }), item.text));
      case 'link': return done(send(request({ op: 'link', dest, url: item.url }), item.url));
      case 'object': return done(send(request({ op: 'open', target: { kind: 'object', objectId: item.hit.objectId } })));
      case 'place': return done(send(request({ op: 'open', target: item.place.target })));
      case 'event': {
        const { day, row } = item.event;
        const act = eventAct(item.event, now); // as the row says it, however long it has been on screen
        return done(send(request(act === 'day' ? { op: 'open', target: { kind: 'day', date: day } } : { op: 'event', act, day, key: row.occ.key })));
      }
      case 'command': return done(runCommand(item.command));
    }
  }

  /** Enter: the selected row. Typed faster than the search answers, it waits for the rows of these words, so that it
   *  opens the note they name instead of capturing them (or the other way round). */
  function enter(): void {
    if (!typed || answer?.q === typed) return run(items[selected]);
    if (waiting.current === typed) return;
    waiting.current = typed;
    void search(typed);
  }
  useEffect(() => {
    if (!answer || waiting.current !== answer.q) return;
    waiting.current = null;
    run(items[selected]);
  });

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
    // An input method's Enter and arrows choose its characters.
    if (e.nativeEvent.isComposing) return;
    const move = (by: number) => pick(items[(selected + by + items.length) % items.length]);
    // The tools sit in a row, so ←→ move between them too; with words in the field they move the caret.
    const sideways = !q && items[selected].kind === 'command';
    if (e.key === 'ArrowDown' || (sideways && e.key === 'ArrowRight')) move(1);
    else if (e.key === 'ArrowUp' || (sideways && e.key === 'ArrowLeft')) move(-1);
    else if (e.key === 'Tab') toggleDest();
    else if (e.key === 'Escape') hide();
    else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { if (typed) run(captureItem(typed)); }
    else if (e.key === 'Enter') enter();
    else return;
    e.preventDefault();
  }

  function onPaste(e: ClipboardEvent<HTMLInputElement>): void {
    const image = [...e.clipboardData.files].find((f) => f.type.startsWith('image/'));
    if (!image) return;
    e.preventDefault();
    void sendMedia('image', image, stamp('Image')).catch(fail);
  }

  const active = items[selected];
  return (
    <div ref={rootRef} className="lx" role="dialog" aria-label="Quick actions">
      {/* A click on a row or a tool leaves the focus in the field. */}
      <div className="lx-panel" onMouseDown={(e) => { if (e.target !== inputRef.current) e.preventDefault(); }}>
        {recording
          ? <RecordingField elapsed={recorder.elapsed} levels={recorder.levels} dest={dest} />
          : <SearchField inputRef={inputRef} q={q} active={active} onKeyDown={onKeyDown} onPaste={onPaste} onQuery={setQuery} />}
        {status && <div className="lx-status" role="status">{status}</div>}
        {!recording && <ResultList sections={sections} active={active} q={typed} now={now} dest={dest} onHover={pick} onRun={run} />}
        <Foot active={active} recording={recording} dest={dest} onRun={run} onToggleDest={toggleDest} />
      </div>
    </div>
  );
}
