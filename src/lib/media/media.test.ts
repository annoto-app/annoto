// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { blobToBase64, base64ToBlob, pickRecordingMime, peaks, formatDuration, checkAttachment, imageMimeFromBytes, MAX_ATTACHMENT_BYTES } from './media';

describe('media helpers', () => {
  it('round-trips bytes through base64', async () => {
    const bytes = new Uint8Array(70_000).map((_, i) => i % 251); // > one chunk
    const b64 = await blobToBase64(new Blob([bytes]));
    const back = new Uint8Array(await base64ToBlob(b64, 'audio/mp4').arrayBuffer());
    expect(back).toEqual(bytes);
    expect(base64ToBlob(b64, 'audio/mp4').type).toBe('audio/mp4');
  });

  it('records in the first container the platform supports', () => {
    expect(pickRecordingMime((m) => m === 'audio/mp4')).toBe('audio/mp4'); // WebKit
    expect(pickRecordingMime((m) => m.startsWith('audio/webm'))).toBe('audio/webm;codecs=opus'); // Chromium
    expect(pickRecordingMime(() => false)).toBe('');
  });

  it('reduces samples to n normalised peaks', () => {
    const samples = new Float32Array([0, 0.5, -1, 0.25, 0, 0, 0.1, -0.2]);
    expect(peaks(samples, 4)).toEqual([0.5, 1, 0, 0.2]);
    expect(peaks(new Float32Array(0), 3)).toEqual([0, 0, 0]);
  });

  it('formats durations as m:ss', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(65.4)).toBe('1:05');
    expect(formatDuration(Number.NaN)).toBe('0:00');
  });

  it('rejects files that are too big or of the wrong kind', () => {
    expect(checkAttachment({ size: 10, type: 'image/png' }, 'image')).toBeNull();
    expect(checkAttachment({ size: 10, type: 'audio/mpeg' }, 'image')).toMatch(/not an image/i);
    expect(checkAttachment({ size: MAX_ATTACHMENT_BYTES + 1, type: 'audio/mpeg' }, 'audio')).toMatch(/too big/i);
  });
});

describe('imageMimeFromBytes', () => {
  it('recognises PNG and both TIFF byte orders, nothing else', () => {
    expect(imageMimeFromBytes(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d]))).toBe('image/png');
    expect(imageMimeFromBytes(new Uint8Array([0x49, 0x49, 0x2a, 0x00]))).toBe('image/tiff');
    expect(imageMimeFromBytes(new Uint8Array([0x4d, 0x4d, 0x00, 0x2a]))).toBe('image/tiff');
    expect(imageMimeFromBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46]))).toBeNull();
    expect(imageMimeFromBytes(new Uint8Array())).toBeNull();
  });
});
