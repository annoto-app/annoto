import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => null), isTauri: vi.fn(() => false) }));
// fn comes from the app (src-tauri/src/fn_key.rs), never as a page key event.
let fnKey: ((e: { payload: unknown }) => void) | undefined;
vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn(async (name: string, cb: (e: { payload: unknown }) => void) => { if (name === 'keys://fn') fnKey = cb; return () => {}; }),
  emitTo: vi.fn(),
}));
import { invoke, isTauri } from '@tauri-apps/api/core';
import { keysFor, resetKeys } from '../../lib/keymap/keymap';
import { KeyboardSection } from './KeyboardSection';

const asMac = (mac = true) => Object.defineProperty(window.navigator, 'userAgent', { configurable: true, value: mac ? 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_6)' : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' });
const field = (name: RegExp) => screen.getByRole('button', { name });
const change = field;

beforeEach(() => {
  localStorage.clear();
  resetKeys();
  vi.mocked(invoke).mockReset().mockResolvedValue(null);
  vi.mocked(isTauri).mockReturnValue(false);
  fnKey = undefined;
  asMac();
});

describe('KeyboardSection', () => {
  it('a shortcut changes to the keys pressed after a click, and is kept', async () => {
    render(<KeyboardSection />);
    fireEvent.click(change(/^Search or create: ⌘K/));
    expect(screen.getByText('Type shortcut')).toBeInTheDocument();
    fireEvent.keyDown(change(/^Search or create: listening/), { key: 'p', code: 'KeyP', metaKey: true });
    expect(keysFor('search')).toBe('Mod+KeyP');
    expect(await screen.findByRole('button', { name: /^Search or create: ⌘P/ })).toBeInTheDocument();
    expect(localStorage.getItem('annoto-keymap')).toContain('Mod+KeyP');
  });

  it('a clash says what owns the keys and keeps listening; Esc keeps the old ones', () => {
    render(<KeyboardSection />);
    fireEvent.click(change(/^Search or create: ⌘K/));
    fireEvent.keyDown(change(/^Search or create: listening/), { key: 't', code: 'KeyT', metaKey: true });
    expect(screen.getByRole('alert')).toHaveTextContent('⌘T: Already used for New tab');
    expect(screen.getByText('Type shortcut')).toBeInTheDocument();
    fireEvent.keyDown(change(/^Search or create: listening/), { key: 'Escape', code: 'Escape' });
    expect(keysFor('search')).toBe('Mod+KeyK');
    expect(screen.queryByText('Type shortcut')).toBeNull();
  });

  it('hears the keys even when the field never got focus (WebKit does not focus a clicked button)', async () => {
    render(<KeyboardSection />);
    fireEvent.click(field(/^New tab: ⌘T/));
    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.keyDown(document.body, { key: 'Meta', code: 'MetaLeft', metaKey: true });
    expect([...field(/^New tab: listening/).querySelectorAll('kbd')].map((k) => k.textContent)).toEqual(['⌘']);
    fireEvent.keyDown(document.body, { key: 'y', code: 'KeyY', metaKey: true });
    expect(keysFor('newTab')).toBe('Mod+KeyY');
    expect(await screen.findByRole('button', { name: /^New tab: ⌘Y/ })).toBeInTheDocument();
  });

  it('a click elsewhere stops listening and keeps the keys', () => {
    render(<KeyboardSection />);
    fireEvent.click(field(/^New tab: ⌘T/));
    fireEvent.pointerDown(document.body);
    expect(field(/^New tab: ⌘T/)).toBeInTheDocument();
    expect(keysFor('newTab')).toBe('Mod+KeyT');
  });

  it('shows the modifiers held while listening, as keycaps', () => {
    render(<KeyboardSection />);
    fireEvent.click(field(/^New object: ⌘N/));
    const listening = field(/^New object: listening/);
    fireEvent.keyDown(listening, { key: 'Meta', code: 'MetaLeft', metaKey: true });
    fireEvent.keyDown(listening, { key: 'Shift', code: 'ShiftLeft', metaKey: true, shiftKey: true });
    expect([...listening.querySelectorAll('kbd')].map((k) => k.textContent)).toEqual(['⌘', '⇧']);
    fireEvent.keyUp(listening, { key: 'Shift', code: 'ShiftLeft', metaKey: true });
    expect([...listening.querySelectorAll('kbd')].map((k) => k.textContent)).toEqual(['⌘']);
  });

  it('a changed shortcut can go back to its default', async () => {
    render(<KeyboardSection />);
    fireEvent.click(change(/^Archive the item: E/));
    fireEvent.keyDown(change(/^Archive the item: listening/), { key: 'x', code: 'KeyX' });
    expect(keysFor('inboxArchive')).toBe('KeyX');
    fireEvent.click(await screen.findByRole('button', { name: 'Reset Archive the item to E' }));
    expect(keysFor('inboxArchive')).toBe('KeyE');
  });

  it('the launcher moves its global shortcut, and says so when another app holds the keys', async () => {
    render(<KeyboardSection />);
    fireEvent.click(change(/^Launcher, from any app: ⌘⌥A/));
    fireEvent.keyDown(change(/^Launcher, from any app: listening/), { key: 'Dead', code: 'KeyL', metaKey: true, altKey: true });
    expect(invoke).toHaveBeenCalledWith('launcher_suspend_shortcut', { suspended: true });
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('launcher_set_shortcut', { accelerator: 'CommandOrControl+alt+KeyL' }));
    await waitFor(() => expect(invoke).toHaveBeenLastCalledWith('launcher_suspend_shortcut', { suspended: false }));
    await waitFor(() => expect(keysFor('launcher')).toBe('Mod+Alt+KeyL'));

    vi.mocked(invoke).mockImplementation(async (cmd) => {
      if (cmd === 'launcher_set_shortcut') throw new Error('Another app uses it');
      return null;
    });
    fireEvent.click(await screen.findByRole('button', { name: /^Launcher, from any app: ⌘⌥L/ }));
    fireEvent.keyDown(change(/^Launcher, from any app: listening/), { key: 'Dead', code: 'KeyS', metaKey: true, altKey: true });
    expect(await screen.findByRole('alert')).toHaveTextContent('Another app uses it');
    expect(keysFor('launcher')).toBe('Mod+Alt+KeyL');
    expect(change(/^Launcher, from any app: listening/)).toBeInTheDocument(); // still listening
  });

  it('on Windows the launcher takes Ctrl as Ctrl, and the Windows key as Win', async () => {
    asMac(false);
    render(<KeyboardSection />);
    fireEvent.click(change(/^Launcher, from any app: Win\+Alt\+A/));
    fireEvent.keyDown(change(/^Launcher, from any app: listening/), { key: 'l', code: 'KeyL', ctrlKey: true, altKey: true });
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('launcher_set_shortcut', { accelerator: 'CommandOrControl+alt+KeyL' }));
    await waitFor(() => expect(keysFor('launcher')).toBe('Mod+Alt+KeyL'));

    fireEvent.click(await screen.findByRole('button', { name: /^Launcher, from any app: Ctrl\+Alt\+L/ }));
    fireEvent.keyDown(change(/^Launcher, from any app: listening/), { key: 'k', code: 'KeyK', metaKey: true, altKey: true });
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('launcher_set_shortcut', { accelerator: 'super+alt+KeyK' }));
    await waitFor(() => expect(keysFor('launcher')).toBe('Super+Alt+KeyK'));
  });

  it('fn on its own, which the page never sees, comes from the app and becomes the dictate key', async () => {
    vi.mocked(isTauri).mockReturnValue(true);
    render(<KeyboardSection />);
    fireEvent.click(change(/^Dictate: ⌘⇧D/));
    await waitFor(() => expect(fnKey).toBeDefined());
    act(() => fnKey!({ payload: { state: 'down', inAnnoto: true, app: null } }));
    expect(screen.getByText('fn')).toBeInTheDocument();
    act(() => fnKey!({ payload: { state: 'up', inAnnoto: true, app: null } }));
    await waitFor(() => expect(keysFor('dictate')).toBe('Fn'));
    expect(await screen.findByRole('button', { name: /^Dictate: fn\. Change/ })).toBeInTheDocument();
    expect(screen.getByText(/Press 🌐 key to/)).toBeInTheDocument();
  });
});
