import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';

const invoke = vi.fn(async (_cmd: string, _args?: unknown): Promise<unknown> => undefined);
const handlers = new Map<string, (e: { payload: unknown }) => void>();

vi.mock('@tauri-apps/api/core', () => ({ invoke: (cmd: string, args?: unknown) => invoke(cmd, args) }));
vi.mock('@tauri-apps/api/event', () => ({
  listen: async (name: string, cb: (e: { payload: unknown }) => void) => { handlers.set(name, cb); return () => handlers.delete(name); },
  emitTo: async () => {},
}));
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ onFocusChanged: async (cb: (e: { payload: unknown }) => void) => { handlers.set('focus', cb); return () => {}; } }),
}));

const recorder = { recording: false, elapsed: 0, levels: [] as number[], start: vi.fn(async () => {}), stop: vi.fn(), cancel: vi.fn() };
vi.mock('../components/doc-editor/media/useRecorder', () => ({ useRecorder: () => recorder }));

const { Launcher } = await import('./Launcher');

function selectedLabel(): string | null | undefined {
  const o = screen.getAllByRole('option').find((x) => x.getAttribute('aria-selected') === 'true');
  return o?.getAttribute('aria-label') ?? o?.textContent;
}

describe('Launcher', () => {
  beforeEach(() => invoke.mockClear());

  it('closing resets the selection, so the next Enter runs the first row', async () => {
    render(<Launcher />);
    const input = screen.getByRole('textbox', { name: 'Capture or search' });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(selectedLabel()).toContain('Record an audio note');
    await act(async () => { fireEvent.keyDown(input, { key: 'Escape' }); });
    expect(invoke).toHaveBeenCalledWith('launcher_hide', undefined);
    expect(selectedLabel()).toContain('Screenshot an area');
  });

  it('image from clipboard reads the native pasteboard, not navigator.clipboard', async () => {
    invoke.mockImplementation(async (cmd: string) => (cmd === 'launcher_clipboard_image' ? new ArrayBuffer(0) : undefined));
    render(<Launcher />);
    const input = screen.getByRole('textbox', { name: 'Capture or search' });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }); });
    expect(invoke).toHaveBeenCalledWith('launcher_clipboard_image', undefined);
    expect(screen.getByText('No image on the clipboard')).toBeTruthy();
  });
});

describe('Launcher tiles', () => {
  it('empty query shows the three tools; ←→ move between them; no image upload', () => {
    render(<Launcher />);
    const input = screen.getByRole('textbox', { name: 'Capture or search' });
    expect(screen.getByRole('listbox', { name: 'Quick actions' }).querySelectorAll('[role=option]')).toHaveLength(3);
    expect(screen.queryByRole('option', { name: /Choose an image/ })).toBeNull();
    fireEvent.keyDown(input, { key: 'ArrowRight' });
    expect(selectedLabel()).toBe('Image from clipboard');
    fireEvent.keyDown(input, { key: 'ArrowLeft' });
    expect(selectedLabel()).toBe('Screenshot an area');
  });

  it('typing swaps the tiles for results, capture first', () => {
    render(<Launcher />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Capture or search' }), { target: { value: 'milk' } });
    expect(screen.queryByRole('listbox', { name: 'Quick actions' })).toBeNull();
    expect(selectedLabel()).toContain('Capture');
  });

  it('hovering a tool does not select it (only the keyboard opens its label)', () => {
    render(<Launcher />);
    fireEvent.mouseEnter(screen.getByRole('option', { name: 'Record an audio note' }));
    expect(selectedLabel()).toBe('Screenshot an area');
  });

  it('while recording the tools stay, the mic becomes stop-and-save, the rest are off', () => {
    recorder.recording = true;
    try {
      render(<Launcher />);
      expect(screen.getByRole('option', { name: 'Stop and save the audio note' })).toBeTruthy();
      expect(screen.getByRole('option', { name: 'Screenshot an area' }).hasAttribute('disabled')).toBe(true);
    } finally {
      recorder.recording = false;
    }
  });

  it('a denied microphone reads as a plain sentence, not the browser error', async () => {
    recorder.start.mockRejectedValueOnce(new DOMException('The request is not allowed by the user agent', 'NotAllowedError'));
    render(<Launcher />);
    const input = screen.getByRole('textbox', { name: 'Capture or search' });
    fireEvent.keyDown(input, { key: 'ArrowLeft' });
    await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }); });
    expect(screen.getByRole('status').textContent).toMatch(/can't use the microphone/);
  });
});
