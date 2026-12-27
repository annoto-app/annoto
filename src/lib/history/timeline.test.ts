import { describe, expect, it } from 'vitest';
import type { DocLine } from './versionDiff';
import { changeShort, changeSize, changeText, nearestFirst, notchAt, notchHeight } from './timeline';

const line = (text: string): DocLine => ({ kind: 'paragraph', text, depth: 0 });

describe('changeSize', () => {
  it('counts the words added and removed, in whole lines and inside a line', () => {
    const before = [line('Ship the beta on Friday'), line('Old idea')];
    const after = [line('Ship the release on Friday'), line('Two next steps')];
    expect(changeSize(before, after)).toEqual({ added: 4, removed: 3 });
  });

  it('is nothing for the same text', () => {
    expect(changeSize([line('Same')], [line('Same')])).toEqual({ added: 0, removed: 0 });
  });
});

describe('changeText', () => {
  it('reads as words', () => {
    expect(changeText({ added: 1, removed: 0 })).toBe('1 word added');
    expect(changeText({ added: 5, removed: 2 })).toBe('5 words added, 2 removed');
    expect(changeText({ added: 0, removed: 3 })).toBe('3 words removed');
    expect(changeText({ added: 0, removed: 0 })).toBe('no text changed');
    expect(changeShort({ added: 5, removed: 2 })).toBe('+5 −2 words');
    expect(changeShort({ added: 1, removed: 0 })).toBe('+1 word');
    expect(changeShort({ added: 0, removed: 0 })).toBe('No text changed');
  });
});

describe('notchHeight', () => {
  it('grows with the words changed, within its bounds', () => {
    const none = notchHeight({ added: 0, removed: 0 });
    const some = notchHeight({ added: 3, removed: 1 });
    const lots = notchHeight({ added: 900, removed: 0 });
    expect(none).toBeLessThan(notchHeight({ added: 1, removed: 0 }));
    expect(some).toBeLessThan(lots);
    expect(lots).toBe(notchHeight({ added: 9000, removed: 0 }));
  });
});

describe('notchAt', () => {
  it('is the nearest of the steps, kept inside the row', () => {
    expect(notchAt(0, 4)).toBe(0);
    expect(notchAt(0.6, 4)).toBe(2);
    expect(notchAt(-1, 4)).toBe(0);
    expect(notchAt(2, 4)).toBe(4);
  });
});

describe('nearestFirst', () => {
  it('goes outwards from where the cursor is, up to a limit', () => {
    expect(nearestFirst(5, 2, 9)).toEqual([2, 1, 3, 0, 4]);
    expect(nearestFirst(200, 199, 3)).toEqual([199, 198, 197]);
  });
});
