import { describe, it, expect, beforeEach } from 'vitest';
import { ACTIONS, comboOf, defaultKeys, formatCombo, keysFor, matches, resetKeys, setKeys, toAccelerator, validate } from './keymap';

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
    expect(comboOf(ev('KeyA', { metaKey: true, altKey: true }))).toBe('Mod+Alt+KeyA');
    expect(comboOf(ev('KeyK', { ctrlKey: true, shiftKey: true }))).toBe('Mod+Shift+KeyK');
    expect(comboOf(ev('KeyJ'))).toBe('KeyJ');
    expect(comboOf(ev('MetaLeft', { metaKey: true }))).toBeNull(); // a modifier alone is not a combo yet
  });

  it('matches an event against a combo exactly', () => {
    expect(matches(ev('KeyK', { metaKey: true }), 'Mod+KeyK')).toBe(true);
    expect(matches(ev('KeyK', { ctrlKey: true }), 'Mod+KeyK')).toBe(true);
    expect(matches(ev('KeyK', { metaKey: true, shiftKey: true }), 'Mod+KeyK')).toBe(false);
    expect(matches(ev('KeyJ'), 'KeyJ')).toBe(true);
    expect(matches(ev('KeyJ', { metaKey: true }), 'KeyJ')).toBe(false);
  });

  it('shows a combo the way the platform writes it', () => {
    expect(formatCombo('Mod+Alt+KeyA', 'global', true)).toBe('⌘⌥A');
    expect(formatCombo('Mod+Alt+KeyA', 'global', false)).toBe('Win+Alt+A');
    expect(formatCombo('Mod+Shift+KeyK', 'app', false)).toBe('Ctrl+Shift+K');
    expect(formatCombo('Mod+Comma', 'app', true)).toBe('⌘,');
    expect(formatCombo('KeyJ', 'inbox', true)).toBe('J');
  });

  it('turns the launcher combo into the accelerator Tauri registers', () => {
    expect(toAccelerator('Mod+Alt+KeyA')).toBe('super+alt+KeyA');
  });

  it('refuses combos that would clash or misfire, and says why', () => {
    expect(validate('search', 'KeyP')).toBe('Needs ⌘ or Ctrl');
    expect(validate('search', 'Mod+KeyT')).toBe('Already used for New tab');
    expect(validate('search', 'Mod+KeyC')).toBe('Reserved for copy, paste and editing');
    expect(validate('search', 'Mod+Digit3')).toBe('Reserved for switching tabs');
    expect(validate('inboxArchive', 'Mod+KeyE')).toBe('One key, no ⌘ ⌥ ⇧');
    expect(validate('inboxArchive', 'KeyJ')).toBe('Already used for Next item');
    expect(validate('launcher', 'KeyL')).toBe('Needs ⌘ or ⌥');
    expect(validate('launcher', 'Mod+KeyK')).toBe('Already used for Search or create');
    expect(validate('search', 'Mod+KeyP')).toBeNull();
    expect(validate('search', 'Mod+KeyK')).toBeNull(); // its own combo again
  });

  it('every default is valid: none clashes with another or with editing', () => {
    for (const { id } of ACTIONS) expect(validate(id, defaultKeys(id)), id).toBeNull();
  });
});
