import { useCallback, useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react';
import { Mic, Pause, Play, Square, Upload } from 'lucide-react';
import { X } from '../../../lib/icons/ui';
import { useWorkspaceStoreApi } from '../../../stores/WorkspaceContext';
import { AUDIO_BARS, analyseAudio, checkAttachment, formatDuration } from '../../../lib/media/media';
import { takePendingFile } from '../../../lib/media/pending';
import { primeAttachmentUrl, useAttachmentUrl } from './useAttachmentUrl';
import { useRecorder } from './useRecorder';
import { MediaMeta } from './MediaMeta';
import { IconButton } from '../../ui/IconButton';
import { Button } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';

function Waveform({ bars, progress, onSeek }: { bars: number[]; progress: number; onSeek?: (ratio: number) => void }): ReactElement {
  return (
    <div className="audio-wave" role={onSeek ? 'slider' : undefined} aria-label={onSeek ? 'Seek' : undefined}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}
      onMouseDown={onSeek && ((e) => { const r = e.currentTarget.getBoundingClientRect(); onSeek((e.clientX - r.left) / r.width); })}>
      {bars.map((h, i) => (
        <span key={i} className={i / bars.length < progress ? 'audio-wave__bar audio-wave__bar--on' : 'audio-wave__bar'} style={{ transform: `scaleY(${Math.max(0.12, h)})` }} />
      ))}
    </div>
  );
}

/** The <audio> element is imperative by nature; keep its mutation out of the component body. */
function seekTo(el: HTMLAudioElement, seconds: number): void {
  el.currentTime = seconds;
}

interface PlayerProps {
  url: string;
  duration: number;
  bars: number[];
  title: string;
  caption?: string;
  onChange: (patch: { title?: string; caption?: string }) => void;
  /** Play from here; a new object each time, so the same moment can be asked twice. */
  playFrom?: { seconds: number } | null;
  fallbackName?: string;
  kind?: 'audio note' | 'recording';
  /** Another waveform than the plain one (a recording's). */
  wave?: (w: WaveState) => ReactNode;
  /** Where the audio is, every frame while it plays; null before it was ever listened to, and after its end. */
  onTime?: (seconds: number | null) => void;
}

export interface WaveState {
  time: number;
  total: number;
  seek: (ratio: number) => void;
  toggle: () => void;
}

export function AudioPlayer({ url, duration, bars, title, caption, onChange, playFrom = null, fallbackName = 'Voice memo', kind = 'audio note', wave, onTime }: PlayerProps): ReactElement {
  const [el, setEl] = useState<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [metaDuration, setMetaDuration] = useState(0);
  // rAF while playing: timeupdate fires ~4×/s, too coarse for the waveform fill.
  useEffect(() => {
    if (!playing || !el) return;
    let raf = 0;
    const tick = () => { setTime(el.currentTime); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, el]);
  useEffect(() => {
    if (!playFrom || !el) return;
    seekTo(el, playFrom.seconds);
    void el.play();
  }, [playFrom, el]);
  const total = duration || metaDuration;
  const seek = (ratio: number) => { if (el && total) { seekTo(el, ratio * total); setTime(ratio * total); } };
  const toggle = () => { if (el) void (el.paused ? el.play() : el.pause()); };
  const clock = playing || time ? [time, ...(total ? [total] : [])] : [total];
  useEffect(() => { onTime?.(playing || time ? time : null); }, [onTime, playing, time]);
  return (
    <div className="audio-note audio-note--player">
      <button type="button" className="audio-note__play" aria-label={playing ? 'Pause' : 'Play'}
        onClick={toggle}>
        {playing ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
      </button>
      <MediaMeta kind={kind} title={title} caption={caption} onChange={onChange} fallbackName={fallbackName}
        aside={<span className="audio-note__time">{clock.map(formatDuration).join(' / ')}</span>}>
        {wave ? wave({ time, total, seek, toggle }) : <Waveform bars={bars} progress={total ? time / total : 0} onSeek={seek} />}
      </MediaMeta>
      <audio ref={setEl} src={url} preload="metadata" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
        onLoadedMetadata={(e) => { const d = e.currentTarget.duration; if (Number.isFinite(d)) setMetaDuration(d); }}
        onEnded={() => { setPlaying(false); setTime(0); }} />
    </div>
  );
}

export { Waveform };

/**
 * Audio note block. Empty → record from the mic or import a file; recording shows
 * a live meter + timer; saved → player with a seekable waveform.
 */
export function AudioNoteView({ node, updateAttributes }: NodeViewProps): ReactElement {
  const store = useWorkspaceStoreApi();
  const attachmentId = node.attrs.attachmentId as string | null;
  const pendingId = node.attrs.pendingId as string | null;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const rec = useRecorder();
  const saved = useAttachmentUrl(attachmentId);

  const save = useCallback(async (blob: Blob, name: string, fallbackDuration = 0) => {
    const problem = checkAttachment(blob, 'audio');
    if (problem) { setError(problem); return; }
    setError(null);
    setSaving(true);
    try {
      const { duration, peaks } = await analyseAudio(blob, fallbackDuration);
      const id = await store.getState().saveAttachment(blob, name);
      primeAttachmentUrl(id, URL.createObjectURL(blob));
      updateAttributes({ attachmentId: id, pendingId: null, duration, peaks });
    } catch {
      setError("Couldn't save the audio. Try again.");
    } finally {
      setSaving(false);
    }
  }, [store, updateAttributes]);

  useEffect(() => {
    const file = takePendingFile(pendingId);
    // next microtask: saving sets state, which must not happen synchronously in the effect
    if (file) queueMicrotask(() => void save(file, file.name));
  }, [pendingId, save]);

  const record = async () => {
    try { setError(null); await rec.start(); }
    catch { setError('Microphone unavailable — check that Annoto may use it in System Settings › Privacy.'); }
  };
  const stop = async () => {
    const elapsed = rec.elapsed;
    const blob = await rec.stop();
    void save(blob, `Voice memo ${new Date().toLocaleString()}`, elapsed);
  };

  let body: ReactElement;
  if (attachmentId && saved.status === 'ready') {
    body = (
      <AudioPlayer url={saved.url} duration={node.attrs.duration as number} bars={(node.attrs.peaks as number[] | null) ?? Array(AUDIO_BARS).fill(0.3)}
        title={(node.attrs.title as string) || ''} caption={(node.attrs.caption as string) || ''} onChange={updateAttributes} />
    );
  } else if (saving || (attachmentId && saved.status === 'loading')) {
    body = <div className="audio-note audio-note--busy"><span className="audio-note__spinner" /><span>{saving ? 'Saving…' : 'Loading…'}</span></div>;
  } else if (rec.recording) {
    body = (
      <div className="audio-note audio-note--rec">
        <span className="audio-note__dot" aria-hidden="true" />
        <Waveform bars={[...Array(Math.max(0, 32 - rec.levels.length)).fill(0), ...rec.levels]} progress={1} />
        <span className="audio-note__time">{formatDuration(rec.elapsed)}</span>
        <button type="button" className="audio-note__icon" aria-label="Discard recording" onClick={rec.cancel}><X size={15} /></button>
        <button type="button" className="audio-note__stop" aria-label="Stop and save" onClick={() => void stop()}><Square size={12} fill="currentColor" /></button>
      </div>
    );
  } else {
    body = (
      <>
        <EmptyState framed icon={<Mic />} title={attachmentId ? 'Audio not found' : 'Audio note'}
          hint={error ?? 'Record a voice memo, or import an audio file.'}
          action={<>
            <Button variant="danger" size="sm" leadingIcon={<Mic size={14} />} onClick={() => void record()}>Record</Button>
            <IconButton size="sm" label="Import audio file" onClick={() => input.current?.click()}><Upload size={14} /></IconButton>
          </>} />
        <input ref={input} type="file" accept="audio/*" hidden
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void save(f, f.name); e.target.value = ''; }} />
      </>
    );
  }
  return <NodeViewWrapper className="media-block" contentEditable={false}>{body}</NodeViewWrapper>;
}
