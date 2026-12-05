// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import type { AnnotoObject } from '../../types/domain';
import { addDictionaryWord, dictionaryWords, removeDictionaryWord, resetDictionaryCache, workspaceNames } from './vocabulary';

const obj = (title: string, over: Partial<AnnotoObject> = {}): AnnotoObject =>
  ({ id: title, typeId: 'page', title, properties: null, inbox: false, createdAt: '2026-11-01', updatedAt: '2026-11-01', ...over });

describe('dictionary', () => {
  beforeEach(() => { localStorage.clear(); resetDictionaryCache(); });

  it('adds words once in any case, trimmed, and keeps them on this device', () => {
    expect(addDictionaryWord('  Quellmann ')).toBe(true);
    expect(addDictionaryWord('quellmann')).toBe(false);
    expect(addDictionaryWord('   ')).toBe(false);
    addDictionaryWord('Annoto');
    resetDictionaryCache();
    expect(dictionaryWords()).toEqual(['Quellmann', 'Annoto']);
    removeDictionaryWord('Quellmann');
    expect(dictionaryWords()).toEqual(['Annoto']);
  });

  it('a broken saved value reads as empty', () => {
    localStorage.setItem('annoto.dictation.words', '{not json');
    expect(dictionaryWords()).toEqual([]);
  });
});

describe('workspaceNames', () => {
  it('keeps titles that read as names, newest first, never daily notes or the Inbox', () => {
    const objects = [
      obj('Tobias Quellmann', { updatedAt: '2026-11-20' }),
      obj('Meeting with Tobias'),
      obj('Acme 2', { updatedAt: '2026-11-25' }),
      obj('Project Bramble Alpha Beta'),
      obj('2026-11-28', { typeId: 'daily' }),
      obj('Inbox Thing', { inbox: true }),
      obj(''),
    ];
    expect(workspaceNames(objects, 'daily')).toEqual(['Acme 2', 'Tobias Quellmann']);
  });
});
