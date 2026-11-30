import { describe, it, expect } from 'vitest';
import { relativeTime } from './relativeTime';

describe('relativeTime', () => {
  const now = new Date('2026-06-11T21:00:00.000Z');

  it('returns "Just now" for fewer than 60 seconds ago', () => {
    const t = new Date(now.getTime() - 30 * 1000).toISOString();
    expect(relativeTime(t, now)).toBe('Just now');
  });

  it('returns "Nm ago" for minutes < 60', () => {
    const t = new Date(now.getTime() - 5 * 60 * 1000).toISOString();
    expect(relativeTime(t, now)).toBe('5m ago');
  });

  it('returns "1m ago" for exactly 60 seconds', () => {
    const t = new Date(now.getTime() - 60 * 1000).toISOString();
    expect(relativeTime(t, now)).toBe('1m ago');
  });

  it('returns "Nh ago" for hours < 24', () => {
    const t = new Date(now.getTime() - 2 * 60 * 60 * 1000).toISOString();
    expect(relativeTime(t, now)).toBe('2h ago');
  });

  it('returns "Yesterday" for 1 day ago', () => {
    const t = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
    expect(relativeTime(t, now)).toBe('Yesterday');
  });

  it('returns "Nd ago" for multiple days', () => {
    const t = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000).toISOString();
    expect(relativeTime(t, now)).toBe('3d ago');
  });

  it('uses current time when now is not provided', () => {
    const t = new Date(Date.now() - 10 * 1000).toISOString();
    expect(relativeTime(t)).toBe('Just now');
  });
});
