import { describe, expect, it } from 'vitest';
import { attachmentFileName, nameClaimer, safeFileName } from './fileNames';

describe('safeFileName', () => {
  it('keeps ordinary and unicode titles as they are', () => {
    expect(safeFileName('Weekly review')).toBe('Weekly review');
    expect(safeFileName('Caffè ☕ 日本語')).toBe('Caffè ☕ 日本語');
  });

  it('replaces characters no file system or wikilink accepts', () => {
    expect(safeFileName('Q3 / Q4: plan? <draft> "v2" a\\b *x* |y| #1 [[z]] ^b')).toBe('Q3 - Q4- plan- -draft- -v2- a-b -x- -y- -1 --z-- -b');
  });

  it('falls back to Untitled for empty or dot-only titles', () => {
    expect(safeFileName('')).toBe('Untitled');
    expect(safeFileName('   ')).toBe('Untitled');
    expect(safeFileName('...')).toBe('Untitled');
    expect(safeFileName('', 'Note')).toBe('Note');
  });

  it('drops leading dots and trailing dots or spaces, collapses whitespace and newlines', () => {
    expect(safeFileName('.hidden')).toBe('hidden');
    expect(safeFileName('Ends with dot. ')).toBe('Ends with dot');
    expect(safeFileName('two\nlines\t here')).toBe('two lines here');
  });

  it('renames names Windows reserves', () => {
    expect(safeFileName('CON')).toBe('CON-');
    expect(safeFileName('com1')).toBe('com1-');
    expect(safeFileName('Console')).toBe('Console');
  });

  it('caps long titles without splitting a character', () => {
    const name = safeFileName('😀'.repeat(150));
    expect(Array.from(name)).toHaveLength(100);
    expect(name.endsWith('😀')).toBe(true);
  });

  it('normalizes to NFC so links match on every system', () => {
    expect(safeFileName('Cafe\u0301')).toBe('Caf\u00e9');
  });
});

describe('nameClaimer', () => {
  it('numbers repeats, ignoring case', () => {
    const claim = nameClaimer();
    expect([claim('Notes'), claim('notes'), claim('Notes'), claim('Notes 2')]).toEqual(['Notes', 'notes 2', 'Notes 3', 'Notes 2 2']);
  });
});

describe('attachmentFileName', () => {
  it('keeps the name, adds the id and the extension', () => {
    expect(attachmentFileName({ id: '1b2c3d4e-0000-4000-8000-000000000000', name: 'Screen shot (1).png', mime: 'image/png' })).toBe('Screen-shot-1-1b2c3d4e.png');
  });

  it('takes the extension from the type when the name has none', () => {
    expect(attachmentFileName({ id: 'abcdef12-x', name: 'Weekly sync', mime: 'audio/webm' })).toBe('Weekly-sync-abcdef12.webm');
    expect(attachmentFileName({ id: 'abcdef12-x', name: '', mime: 'audio/mp4' })).toBe('file-abcdef12.m4a');
    expect(attachmentFileName({ id: 'abcdef12-x', name: 'x', mime: 'application/unknown' })).toBe('x-abcdef12.bin');
  });
});
