import { describe, expect, it } from 'vitest';
import { askNotes, ASK_NOTES, looksLikeQuestion, passages, questionWords } from './ask';

describe('questionWords', () => {
  it('keeps the words worth searching for, once each, without the commonest question words', () => {
    expect(questionWords('What did Ines say about the budget? The BUDGET!')).toEqual(['ines', 'budget']);
    expect(questionWords('Cosa abbiamo deciso per il lancio di Q3?')).toEqual(['deciso', 'lancio']);
    expect(questionWords('who is it?')).toEqual([]);
  });
});

describe('looksLikeQuestion', () => {
  it('is a question with a question mark, or three words that start like one', () => {
    expect(looksLikeQuestion('budget?')).toBe(true);
    expect(looksLikeQuestion('when is the offsite')).toBe(true);
    expect(looksLikeQuestion('quando parte il lancio')).toBe(true);
    expect(looksLikeQuestion('Q1 planning review')).toBe(false);
    expect(looksLikeQuestion('who is')).toBe(false);
  });
});

describe('passages', () => {
  it('keeps the lines holding the most words, in the note’s order, within the limit', () => {
    const body = ['Intro about the team.', 'Ines owns the budget.', 'Lunch at noon.', 'The budget is 4k, Ines says.'].join('\n');
    expect(passages(body, ['ines', 'budget'], 60)).toBe('Ines owns the budget.\nThe budget is 4k, Ines says.');
    expect(passages(body, ['ines', 'budget'], 30)).toBe('Ines owns the budget.');
  });

  it('cuts a long line (a transcript) at sentences and keeps the matching ones', () => {
    const filler = 'We talked about the weather for a while. '.repeat(20);
    const body = `${filler}Then Ines said the budget is 4k. ${filler}`;
    const out = passages(body, ['budget']);
    expect(out).toContain('Then Ines said the budget is 4k.');
    expect(out.length).toBeLessThanOrEqual(300); // the piece around it, not the whole transcript
  });

  it('gives the start of a note that matched only by its title', () => {
    expect(passages('First line.\nSecond line.', ['offsite'], 15)).toBe('First line.');
  });
});

describe('askNotes', () => {
  it('reads at most a few notes, each with its heading and best passages', () => {
    const hits = Array.from({ length: ASK_NOTES + 2 }, (_, i) => ({ objectId: `o${i}`, title: `Note ${i}`, body: `Line about budget ${i}.` }));
    const notes = askNotes(hits, ['budget'], (h) => `${h.title} (Page)`);
    expect(notes).toHaveLength(ASK_NOTES);
    expect(notes[0]).toEqual({ objectId: 'o0', title: 'Note 0', heading: 'Note 0 (Page)', text: 'Line about budget 0.' });
  });
});
