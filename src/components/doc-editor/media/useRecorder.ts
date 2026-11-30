import { useCallback, useEffect, useRef, useState } from 'react';
import { pickRecordingMime } from '../../../lib/media/media';

const LIVE_BARS = 32;

interface Live {
  stream: MediaStream;
  recorder: MediaRecorder;
  ctx: AudioContext;
  raf: number;
  chunks: Blob[];
}

/** Microphone recording with a live level meter. `stop()` resolves to the recorded file. */
export function useRecorder() {
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [levels, setLevels] = useState<number[]>([]);
  const live = useRef<Live | null>(null);

  const release = useCallback(() => {
    const l = live.current;
    if (!l) return;
    cancelAnimationFrame(l.raf);
    l.stream.getTracks().forEach((t) => t.stop());
    void l.ctx.close();
    live.current = null;
    setRecording(false);
  }, []);

  useEffect(() => release, [release]);

  /** Throws when the mic is unavailable or permission is denied. */
  const start = useCallback(async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mime = pickRecordingMime((m) => MediaRecorder.isTypeSupported(m));
    const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    recorder.start(250);
    const t0 = performance.now();
    let lastBar = 0;
    const tick = (now: number) => {
      setElapsed((now - t0) / 1000);
      if (now - lastBar > 90) { // one bar every ~90ms scrolls the meter
        lastBar = now;
        analyser.getFloatTimeDomainData(buf);
        const rms = Math.sqrt(buf.reduce((s, v) => s + v * v, 0) / buf.length);
        setLevels((prev) => [...prev.slice(-(LIVE_BARS - 1)), Math.min(1, rms * 6)]);
      }
      if (live.current) live.current.raf = requestAnimationFrame(tick);
    };
    live.current = { stream, recorder, ctx, chunks, raf: requestAnimationFrame(tick) };
    setLevels([]);
    setElapsed(0);
    setRecording(true);
  }, []);

  const stop = useCallback(() => new Promise<Blob>((resolve) => {
    const l = live.current;
    if (!l) return;
    l.recorder.onstop = () => { resolve(new Blob(l.chunks, { type: l.recorder.mimeType || 'audio/mp4' })); release(); };
    l.recorder.stop();
  }), [release]);

  const cancel = useCallback(() => {
    const l = live.current;
    if (!l) return;
    l.recorder.onstop = null;
    l.recorder.stop();
    release();
  }, [release]);

  return { recording, elapsed, levels, start, stop, cancel };
}
