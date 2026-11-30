import { describe, it, expect, vi, beforeEach } from 'vitest';

const invoke = vi.fn();
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...a: unknown[]) => invoke(...a) }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(), emitTo: vi.fn() }));

const { appTarget, moveAnywhereKeys, setAnywhere, anywhereOn, styleFor } = await import('./anywhere');

describe('styleFor', () => {
  it('writes chat apps as messages, mail apps as email, the rest as notes', () => {
    expect(styleFor('com.tinyspeck.slackmacgap')).toBe('message');
    expect(styleFor('com.apple.MobileSMS')).toBe('message');
    expect(styleFor('com.apple.mail')).toBe('email');
    expect(styleFor('com.google.Chrome')).toBe('notes');
    expect(styleFor(null)).toBe('notes');
  });
});

describe('appTarget', () => {
  it('is away, styled for the app, and says when the text was only copied', async () => {
    const target = appTarget({ id: 'com.apple.mail', name: 'Mail' }, async () => 'pasted');
    expect(target).toMatchObject({ away: true, style: 'email', before: '', selection: '' });
    await expect(target.insert('Hi')).resolves.toBe(true);
    const copied = await appTarget(null, async () => 'copied').insert('Hi');
    expect(copied).toEqual({ notice: expect.stringContaining('Accessibility') });
    await expect(appTarget(null, async () => { throw new Error('no'); }).insert('Hi')).resolves.toBe(false);
  });
});

describe('the system-wide shortcut', () => {
  beforeEach(() => { invoke.mockReset(); localStorage.clear(); });

  it('registers the dictate keys when turned on, lets go when off, and remembers', async () => {
    invoke.mockResolvedValue(undefined);
    await setAnywhere(true);
    expect(invoke).toHaveBeenLastCalledWith('dictation_anywhere', { accelerator: 'super+shift+KeyD' });
    expect(anywhereOn()).toBe(true);
    expect(localStorage.getItem('annoto.dictation.anywhere')).toBe('1');
    await moveAnywhereKeys('Mod+Alt+KeyD');
    expect(invoke).toHaveBeenLastCalledWith('dictation_anywhere', { accelerator: 'super+alt+KeyD' });
    await setAnywhere(false);
    expect(invoke).toHaveBeenLastCalledWith('dictation_anywhere', { accelerator: null });
    expect(anywhereOn()).toBe(false);
  });

  it('keys taken by another app keep it off', async () => {
    invoke.mockRejectedValue(new Error('Another app uses these keys'));
    await expect(setAnywhere(true)).rejects.toThrow('Another app');
    expect(anywhereOn()).toBe(false);
    // Off, a key change has nothing to move.
    invoke.mockReset();
    await moveAnywhereKeys('Mod+Alt+KeyD');
    expect(invoke).not.toHaveBeenCalled();
  });
});
