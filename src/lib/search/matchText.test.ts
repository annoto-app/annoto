import { describe, it, expect } from 'vitest';
import { matchPieces, titleMatches } from './matchText';

const marked = (text: string, query: string) => matchPieces(text, query).map((p) => (p.hit ? `[${p.text}]` : p.text)).join('');

describe('matchPieces', () => {
  it('marks where a typed word starts one in the text, any case', () => {
    expect(marked('Working on Kitchen renovation', 'kit')).toBe('Working on [Kit]chen renovation');
    expect(marked('The kitchen, a kitten and a toolkit', 'kit')).toBe('The [kit]chen, a [kit]ten and a toolkit');
  });
  it('marks every typed word, the longest where two fit', () => {
    expect(marked('relaunch the website', 'web re rel')).toBe('[rel]aunch the [web]site');
  });
  it('reads past accents, as the search does', () => {
    expect(marked('La città vecchia', 'citta')).toBe('La [città] vecchia');
    expect(marked('Cafe', 'café')).toBe('[Cafe]');
  });
  it('gives the text back whole when nothing matches', () => {
    expect(matchPieces('Garden plan', 'zzz')).toEqual([{ text: 'Garden plan', hit: false }]);
    expect(matchPieces('', 'a')).toEqual([]);
    expect(marked('a (b) c', '(')).toBe('a (b) c');
  });
});

describe('titleMatches', () => {
  it('needs every typed word to start a word of the title', () => {
    expect(titleMatches('Kitchen renovation', 'kit ren')).toBe(true);
    expect(titleMatches('Kitchen renovation', 'kit plan')).toBe(false);
    expect(titleMatches('Sam Lee', 'kit')).toBe(false);
  });
});
