/** Media helpers for image / audio blocks: base64 storage, recording format, waveform. */

/** Stored in SQLite as base64: keep single files reasonable. */
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
const CHUNK = 0x8000;

export async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  // chunked: String.fromCharCode(...hugeArray) overflows the call stack
  for (let i = 0; i < bytes.length; i += CHUNK) bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(bin);
}

export function base64ToBlob(data: string, mime: string): Blob {
  const bin = atob(data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

/** WebKit (Tauri on macOS) records mp4/AAC, Chromium webm/Opus. '' = let the browser pick. */
export function pickRecordingMime(isSupported: (mime: string) => boolean): string {
  return ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find(isSupported) ?? '';
}

/** Max |sample| per bucket, scaled so the loudest bucket is 1 — the waveform bars. */
export function peaks(samples: Float32Array, n: number): number[] {
  const size = Math.max(1, Math.floor(samples.length / n));
  const out = Array.from({ length: n }, (_, b) => {
    let max = 0;
    for (let i = b * size; i < Math.min(samples.length, (b + 1) * size); i++) max = Math.max(max, Math.abs(samples[i]));
    return max;
  });
  const top = Math.max(...out);
  return top > 0 ? out.map((v) => Math.round((v / top) * 100) / 100) : out;
}

export function formatDuration(seconds: number): string {
  const s = Number.isFinite(seconds) ? Math.max(0, Math.round(seconds)) : 0;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Why a file can't go into an image/audio block, or null when it can. */
export function checkAttachment(file: { size: number; type: string }, kind: 'image' | 'audio'): string | null {
  if (!file.type.startsWith(`${kind}/`)) return `That file is not an ${kind === 'image' ? 'image' : 'audio file'}.`;
  if (file.size > MAX_ATTACHMENT_BYTES) return `That file is too big (max ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB).`;
  return null;
}

/** Waveform bars stored on an audio note. */
export const AUDIO_BARS = 48;

/** Real duration + waveform from the file (MediaRecorder's webm reports no duration). */
export async function analyseAudio(blob: Blob, fallback: number): Promise<{ duration: number; peaks: number[] | null }> {
  try {
    const ctx = new AudioContext();
    const audio = await ctx.decodeAudioData(await blob.arrayBuffer());
    void ctx.close();
    return { duration: audio.duration, peaks: peaks(audio.getChannelData(0), AUDIO_BARS) };
  } catch {
    return { duration: fallback, peaks: null };
  }
}

/** PNG or TIFF by magic number (what the macOS clipboard carries), or null. */
export function imageMimeFromBytes(b: Uint8Array): string | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if ((b[0] === 0x49 && b[1] === 0x49 && b[2] === 0x2a && b[3] === 0x00) || (b[0] === 0x4d && b[1] === 0x4d && b[2] === 0x00 && b[3] === 0x2a)) return 'image/tiff';
  return null;
}
