// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useTheme } from './useTheme';

/** A system appearance the test can flip, as `prefers-color-scheme` would. */
let systemDark = false;
const listeners = new Set<() => void>();
const original = window.matchMedia;

beforeEach(() => {
  document.documentElement.removeAttribute('data-theme');
  localStorage.clear();
  systemDark = false;
  listeners.clear();
  window.matchMedia = ((q: string) => ({
    get matches() { return q.includes('dark') && systemDark; },
    media: q,
    addEventListener: (_: string, cb: () => void) => listeners.add(cb),
    removeEventListener: (_: string, cb: () => void) => listeners.delete(cb),
  })) as unknown as typeof window.matchMedia;
});
afterEach(() => { window.matchMedia = original; });

const flipSystem = (dark: boolean) => act(() => { systemDark = dark; listeners.forEach((cb) => cb()); });

describe('useTheme', () => {
  it('nothing stored follows the system, and changes with it', () => {
    systemDark = true;
    const { result } = renderHook(() => useTheme());
    expect(result.current.choice).toBe('system');
    expect(result.current.theme).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    flipSystem(false);
    expect(result.current.theme).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(localStorage.getItem('annoto-theme')).toBeNull();
  });

  it('a phone colours its own bars like the page, in the theme chosen', () => {
    document.head.innerHTML = '<meta name="theme-color" content="#fafafa">';
    const around = () => document.querySelector('meta[name=theme-color]')?.getAttribute('content');
    const { result } = renderHook(() => useTheme());
    expect(around()).toBe('#fafafa');
    act(() => result.current.setChoice('dark'));
    expect(around()).toBe('#0a0a0a');
    document.head.innerHTML = '';
  });

  it('a stored choice stays', () => {
    localStorage.setItem('annoto-theme', 'light');
    systemDark = true;
    const { result } = renderHook(() => useTheme());
    expect(result.current.choice).toBe('light');
    expect(result.current.theme).toBe('light');
  });

  it('two components share one choice', () => {
    const a = renderHook(() => useTheme());
    const b = renderHook(() => useTheme());
    act(() => a.result.current.setChoice('dark'));
    expect(b.result.current.choice).toBe('dark');
    expect(b.result.current.theme).toBe('dark');
    expect(localStorage.getItem('annoto-theme')).toBe('dark');
  });

  it('toggle from the system picks the opposite of what shows', () => {
    systemDark = true;
    const { result } = renderHook(() => useTheme());
    act(() => result.current.toggle());
    expect(result.current.choice).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(localStorage.getItem('annoto-theme')).toBe('light');
  });

  it('toggle back returns to light', () => {
    localStorage.setItem('annoto-theme', 'dark');
    const { result } = renderHook(() => useTheme());
    expect(result.current.theme).toBe('dark');
    act(() => result.current.toggle());
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(localStorage.getItem('annoto-theme')).toBe('light');
  });
});
