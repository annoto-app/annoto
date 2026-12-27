import { describe, expect, it } from 'vitest';
import { noteGist, notePieces, pieceText } from './pieces';

const text = (t: string) => ({ type: 'text', text: t });
const p = (t: string) => ({ type: 'paragraph', content: [text(t)] });
const h = (t: string) => ({ type: 'heading', attrs: { level: 2 }, content: [text(t)] });
const list = (...items: string[]) => ({ type: 'bulletList', content: items.map((t) => ({ type: 'listItem', content: [p(t)] })) });
const doc = (...content: object[]) => ({ type: 'doc', content }) as Parameters<typeof notePieces>[0];

const LINE = 'Maya books the venue in Lucca by 20 February, and asks who needs a single room there.';
const OTHER = 'If it rains we stay in and use the big room, with the projector Tobias brings from work.';

describe('notePieces', () => {
  it('makes a piece of each paragraph and list item, under the heading it stands under', () => {
    expect(notePieces(doc(p(LINE), h('Offsite'), p(OTHER), list(LINE, OTHER)))).toEqual([
      { heading: '', text: LINE }, { heading: 'Offsite', text: OTHER }, { heading: 'Offsite', text: LINE }, { heading: 'Offsite', text: OTHER },
    ]);
    expect(pieceText({ heading: 'Offsite', text: 'Two nights.' })).toBe('Offsite\nTwo nights.');
    expect(pieceText({ heading: '', text: 'Two nights.' })).toBe('Two nights.');
  });

  it('puts short neighbours together, never across a heading', () => {
    expect(notePieces(doc(list('milk', 'eggs', 'bread'), h('Hardware'), list('nails')))).toEqual([
      { heading: '', text: 'milk\neggs\nbread' }, { heading: 'Hardware', text: 'nails' },
    ]);
  });

  it('cuts a long paragraph at its sentences', () => {
    const pieces = notePieces(doc(p(Array.from({ length: 12 }, (_, i) => `Sentence number ${i} says something about the plan for the spring.`).join(' '))));
    expect(pieces.length).toBeGreaterThan(1);
    expect(pieces.every((x) => x.text.length <= 300 && x.text.endsWith('.'))).toBe(true);
  });

  it('takes a recording apart: its summary, its moments and each turn', () => {
    const recording = { type: 'meetingRecording', attrs: { summary: 'The release moves to Friday, once the checkout works again for everybody who pays by card.', moments: [{ at: '00:10', title: 'Release', line: 'Moved from Tuesday to Friday, as the checkout still refuses one card in twenty of them.' }] },
      content: [p('You: Then we tell the partners today, before they print anything with the old date on it.'), p('Others: I write to them right after this call, and copy the shop so that they know as well.')] };
    expect(notePieces(doc(recording)).map((x) => x.text.split(' ').slice(0, 3).join(' '))).toEqual(['The release moves', 'Release: Moved from', 'You: Then we', 'Others: I write']);
  });

  it('has none for an empty note', () => {
    expect(notePieces(doc())).toEqual([]);
    expect(notePieces(doc({ type: 'paragraph' }, h('Only a heading')))).toEqual([]);
  });

  it('a gist is the title and how the note starts', () => {
    expect(noteGist('Budget call', doc(p('The offsite.'), p('Maya.')))).toBe('Budget call\nThe offsite.\nMaya.');
    expect(noteGist('', doc())).toBe('');
    expect(noteGist('Long', doc(p('x'.repeat(5000)))).length).toBe(600);
  });
});
