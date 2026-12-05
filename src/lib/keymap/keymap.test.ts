// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { ACTIONS, comboOf, defaultKeys, FN, formatCombo, keysFor, matches, resetKeys, setKeys, toAccelerator, validate } from './keymap';

const ev = (code: string, mods: Partial<Pick<KeyboardEvent, 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>> = {}) =>
  ({ code, key: code.replace(/^Key|^Digit/, '').toLowerCase(), metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...mods }) as KeyboardEvent;

beforeEach(() => { localStorage.clear(); resetKeys(); });

describe('keymap', () => {
  it('has defaults, and a saved choice wins and survives a reload', () => {
    expect(keysFor('search')).toBe('Mod+KeyK');
    setKeys('search', 'Mod+KeyP');
    expect(keysFor('search')).toBe('Mod+KeyP');
    expect(JSON.parse(localStorage.getItem('annoto-keymap')!)).toEqual({ search: 'Mod+KeyP' });
    setKeys('search', null);
    expect(keysFor('search')).toBe('Mod+KeyK');
  });

  it('reads a key press as a combo, by physical key so ⌥ and layouts do not change it', () => {
    expect(comboOf(ev('KeyA', { metaKey: true, altKey: true }), true)).toBe('Mod+Alt+KeyA');
    expect(comboOf(ev('KeyK', { ctrlKey: true, shiftKey: true }), true)).toBe('Mod+Shift+KeyK');
    expect(comboOf(ev('KeyJ'))).toBe('KeyJ');
    expect(comboOf(ev('MetaLeft', { metaKey: true }))).toBeNull(); // a modifier alone is not a combo yet
  });

  it('on Windows and Linux reads Ctrl as Ctrl and the Windows key as its own modifier', () => {
    expect(comboOf(ev('KeyA', { ctrlKey: true, altKey: true }), false)).toBe('Mod+Alt+KeyA');
    expect(comboOf(ev('KeyA', { metaKey: true, altKey: true }), false)).toBe('Super+Alt+KeyA');
    expect(formatCombo('Mod+Alt+KeyA', false)).toBe('Ctrl+Alt+A');
    expect(formatCombo('Super+Alt+KeyA', false)).toBe('Win+Alt+A');
    expect(validate('launcher', 'Mod+Alt+KeyL')).toBeNull();
    expect(validate('launcher', 'Super+KeyL')).toBeNull();
    expect(validate('search', 'Super+KeyP')).toBe('Needs ⌘ or Ctrl');
  });

  it('the launcher defaults to the Windows key off a Mac, as Rust registers it', () => {
    expect(defaultKeys('launcher')).toBe('Super+Alt+KeyA'); // jsdom is not a Mac
    expect(keysFor('launcher')).toBe('Super+Alt+KeyA');
    setKeys('launcher', 'Super+Alt+KeyA');
    expect(localStorage.getItem('annoto-keymap')).toBe('{}');
  });

  it('matches an event against a combo exactly', () => {
    expect(matches(ev('KeyK', { ctrlKey: true }), 'Mod+KeyK')).toBe(true);
    expect(matches(ev('KeyK', { ctrlKey: true, shiftKey: true }), 'Mod+KeyK')).toBe(false);
    expect(matches(ev('KeyJ'), 'KeyJ')).toBe(true);
    expect(matches(ev('KeyJ', { ctrlKey: true }), 'KeyJ')).toBe(false);
  });

  it('shows a combo the way the platform writes it', () => {
    expect(formatCombo('Mod+Alt+KeyA', true)).toBe('⌘⌥A');
    expect(formatCombo('Mod+Shift+KeyK', false)).toBe('Ctrl+Shift+K');
    expect(formatCombo('Mod+Comma', true)).toBe('⌘,');
    expect(formatCombo('KeyJ', true)).toBe('J');
  });

  it('turns the launcher combo into the accelerator Tauri registers', () => {
    expect(toAccelerator('Mod+Alt+KeyA')).toBe('CommandOrControl+alt+KeyA'); // ⌘ on a Mac, Ctrl elsewhere
    expect(toAccelerator('Super+Alt+KeyA')).toBe('super+alt+KeyA');
  });

  it('refuses combos that would clash or misfire, and says why', () => {
    expect(validate('search', 'KeyP')).toBe('Needs ⌘ or Ctrl');
    expect(validate('search', 'Mod+KeyT')).toBe('Already used for New tab');
    expect(validate('search', 'Mod+KeyC')).toBe('Reserved for copy, paste and editing');
    expect(validate('search', 'Mod+KeyF')).toBe('Reserved for copy, paste and editing'); // Find in the note
    expect(validate('search', 'Mod+Period')).toBe('Reserved for copy, paste and editing'); // Fold a section
    expect(validate('search', 'Mod+Digit3')).toBe('Reserved for switching tabs');
    expect(validate('inboxArchive', 'Mod+KeyE')).toBe('One key, no ⌘ ⌥ ⇧');
    expect(validate('inboxArchive', 'KeyJ')).toBe('Already used for Next item');
    expect(validate('launcher', 'KeyL')).toBe('Needs ⌘ or ⌥');
    expect(validate('launcher', 'Mod+KeyK')).toBe('Already used for Search or create');
    expect(validate('search', 'Mod+KeyP')).toBeNull();
    expect(validate('search', 'Mod+KeyK')).toBeNull(); // its own combo again
  });

  it('takes fn on its own for the launcher and dictation, which no system shortcut can carry', () => {
    expect(formatCombo(FN, true)).toBe('fn');
    expect(toAccelerator(FN)).toBeNull();
    expect(validate('dictate', FN)).toBeNull();
    expect(validate('launcher', FN)).toBeNull();
    expect(validate('search', FN)).toBe('fn on its own is for the launcher and dictation');
    setKeys('dictate', FN);
    expect(validate('launcher', FN)).toBe('Already used for Dictate');
  });

  it('every default is valid: none clashes with another or with editing', () => {
    for (const { id } of ACTIONS) expect(validate(id, defaultKeys(id)), id).toBeNull();
  });
});
