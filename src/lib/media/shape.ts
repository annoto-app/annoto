/** A recording's waveform. New recordings come with theirs; this reads it from the audio of those that have none. */

/** Bars of a recording's waveform (as many as the recorder makes: `BARS` in src-tauri/src/listen/audio.rs). */
export const RECORDING_BARS = 160;
/** A bar louder than this share of the others does not set the scale: a cough must not flatten the voices. */
const LOUD_BAR = 0.95;
/** But the scale is never under this share of the loudest bar: a few words in a long silence stand out. */
const LEAST_SCALE = 0.25;
/** Enough for loudness; WebKit decodes at this rate, so an hour takes little memory. */
const DECODE_RATE = 8000;

/** How loud each of `n` equal stretches is on average, 0–1: the recorder's own `shape`, from samples. */
export function shape(samples: Float32Array, n: number): number[] {
  if (!samples.length) return Array<number>(n).fill(0);
  const bars = Array.from({ length: n }, (_, bar) => {
    const from = Math.floor((bar * samples.length) / n);
    const to = Math.max(from + 1, Math.floor(((bar + 1) * samples.length) / n));
    let sum = 0;
    for (let i = from; i < to; i++) sum += Math.abs(samples[i]);
    return sum / (to - from);
  });
  const sorted = [...bars].sort((a, b) => a - b);
  const scale = Math.max(sorted[Math.floor(n * LOUD_BAR)], sorted[n - 1] * LEAST_SCALE);
  return bars.map((b) => (scale > 0 ? Math.min(1, b / scale) : 0));
}

/** The same waveform in `n` bars, each the average of those it stands for; one with fewer stays as it is. */
export function inBars(bars: number[], n: number): number[] {
  if (bars.length <= n) return bars;
  return Array.from({ length: n }, (_, i) => {
    const part = bars.slice(Math.floor((i * bars.length) / n), Math.ceil(((i + 1) * bars.length) / n));
    return part.reduce((sum, b) => sum + b, 0) / part.length;
  });
}

export async function shapeOf(audio: Blob): Promise<number[]> {
  const decoded = await new OfflineAudioContext(1, 1, DECODE_RATE).decodeAudioData(await audio.arrayBuffer());
  return shape(decoded.getChannelData(0), RECORDING_BARS);
}
