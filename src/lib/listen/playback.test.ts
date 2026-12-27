import { describe, it, expect } from 'vitest';
import { docTurns, saidAt, speakerBars, turnAt } from './playback';
import type { Line } from './types';

const started = new Date(2026, 9, 19, 10, 0, 40).toISOString();
const lines: Line[] = [
  { source: 'mic', at: 0, text: 'Shall we start?' },
  { source: 'system', at: 5, text: 'Yes, the menu first.' },
  { source: 'system', at: 12, text: 'It opens on click now.' },
  { source: 'mic', at: 15, text: 'Good.' },
  { source: 'system', at: 90, text: 'Then the pricing page.' },
];
const paragraphs = [
  '10:00 You: Shall we start?',
  '10:00 Others: Yes, the menu first. It opens on click now.',
  '10:00 You: Good.',
  '10:02 Others: Then the pricing page.',
];

describe('docTurns', () => {
  it('gives each paragraph the second of its turn, even within one minute', () => {
    expect(docTurns(paragraphs, lines, started).map((t) => t?.at)).toEqual([0, 5, 15, 90]);
  });

  it('keeps the right second when an earlier turn of the same minute is deleted', () => {
    expect(docTurns(paragraphs.slice(2), lines, started).map((t) => t?.at)).toEqual([15, 90]);
  });

  it('falls back to the clock time for an old recording without lines', () => {
    expect(docTurns(paragraphs, null, started).map((t) => t?.at)).toEqual([0, 0, 0, 80]);
  });

  it('counts past midnight', () => {
    const late = new Date(2026, 9, 19, 23, 59, 0).toISOString();
    expect(docTurns(['00:01 You: Still here.'], null, late)[0]?.at).toBe(120);
  });

  it('is null for a paragraph that is no turn, and for all without a start time', () => {
    expect(docTurns(['Only the audio was kept.'], lines, started)).toEqual([null]);
    expect(docTurns(paragraphs, null, null)).toEqual([null, null, null, null]);
  });
});

describe('turnAt', () => {
  const turns = docTurns(paragraphs, lines, started);
  it('is the last turn begun by then, and the first of those begun together', () => {
    expect([turnAt(turns, 7), turnAt(turns, 15), turnAt(turns, 200)]).toEqual([1, 2, 3]);
    expect(turnAt(docTurns(paragraphs, null, started), 10)).toBe(0);
    expect(turnAt([null, null], 10)).toBe(-1);
  });
});

describe('saidAt', () => {
  const turns = docTurns(paragraphs, lines, started);
  it('is the line said at that second', () => {
    expect(saidAt(turns, paragraphs, lines, 13)).toBe('Others: It opens on click now.');
  });

  it('never brings back words edited out of the note', () => {
    const edited = ['10:00 You: Shall we start?', '10:00 Others: Yes, the menu first.'];
    expect(saidAt(docTurns(edited, lines, started), edited, lines, 13)).toBe('Others: Yes, the menu first.');
  });
});

describe('speakerBars', () => {
  it('gives each bar the side that speaks most of its stretch', () => {
    expect(speakerBars(lines, 100, 10)).toEqual(['you', 'others', 'you', 'you', 'you', 'you', 'you', 'you', 'you', 'others']);
  });
});
