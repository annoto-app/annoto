import { describe, it, expect, vi, afterEach } from 'vitest';
import { RECORDING_BARS, inBars, shape, shapeOf } from './shape';

const samples = (n: number, at: (i: number) => number) => Float32Array.from({ length: n }, (_, i) => at(i));

// The same cases as the recorder's own `shape`, in src-tauri/src/listen/audio.rs.
describe('shape', () => {
  it('follows the sound', () => {
    const bars = shape(samples(16_000, (i) => (i < 8000 ? 0 : Math.sin(i))), 160);
    expect(bars).toHaveLength(160);
    expect(bars.slice(0, 80).every((b) => b === 0)).toBe(true);
    expect(bars.slice(80).every((b) => b > 0.9)).toBe(true);
  });

  it('is not flattened by one loud noise', () => {
    const bars = shape(samples(1000, (i) => (i === 500 ? 1 : i % 100 < 50 ? -0.1 : 0)), 100);
    expect(bars[0]).toBeGreaterThan(0.3);
    expect([bars[50], bars[7]]).toEqual([1, 0]);
  });

  it('has all its bars for a sound shorter than them, silent or empty', () => {
    expect(shape(samples(2, (i) => (i + 1) / 4), 4)).toEqual([0.5, 0.5, 1, 1]);
    expect(shape(new Float32Array(9), 4)).toEqual([0, 0, 0, 0]);
    expect(shape(new Float32Array(0), 4)).toEqual([0, 0, 0, 0]);
  });
});

describe('inBars', () => {
  it('draws the same sound in fewer bars, each the average of its own', () => {
    expect(inBars([0, 0, 1, 1], 2)).toEqual([0, 1]);
    const bars = inBars(Array.from({ length: 160 }, (_, i) => (i < 80 ? 0 : 1)), 96);
    expect(bars).toHaveLength(96);
    expect([bars[0], bars[47], bars[48], bars[95]]).toEqual([0, 0, 1, 1]);
  });

  it('leaves a waveform with fewer bars as it is', () => {
    expect(inBars([0, 0.5, 1], 96)).toEqual([0, 0.5, 1]);
  });
});

describe('shapeOf', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('reads the shape from an audio file', async () => {
    vi.stubGlobal('OfflineAudioContext', class {
      decodeAudioData = async (bytes: ArrayBuffer) => ({ getChannelData: () => new Float32Array(bytes.byteLength).fill(0.5) });
    });
    expect(await shapeOf(new Blob([new Uint8Array(320)]))).toEqual(Array(RECORDING_BARS).fill(1));
  });
});
