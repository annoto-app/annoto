import { describe, expect, it } from 'vitest';
import { evidence } from './evidence';

const NOTES = [
  { title: 'Budget call', text: 'The offsite budget is €5,400 for twelve people.\nMaya books the venue by 20 February.' },
  { title: 'Harbor Print', text: 'Brochure: 24 pages, 3,000 copies. €1,870 if we confirm by Friday, €2,050 after.\nTobias needs the files in CMYK.' },
  { title: 'Vet visit', text: 'Miso weighs 4.8 kg. The vet, Dr Halloran, wants a blood test in three months.' },
  { title: 'Trasloco', text: 'I traslocatori arrivano sabato alle 7:30. Il furgone costa 280 euro.' },
];
/** Each note's title with its lines, as the palette lists them. */
const shown = (question: string, answer: string, named: number[] = []) => {
  const { backed, notes } = evidence(question, answer, NOTES, named);
  return { backed, notes: notes.map((n) => [NOTES[n.note].title, ...n.lines]) };
};

describe('evidence', () => {
  it('finds the line that holds the answer, with no help from the model', () => {
    expect(shown('Who books the venue?', 'Maya')).toEqual({ backed: true, notes: [['Budget call', 'Maya books the venue by 20 February.']] });
    expect(shown('How much is the brochure if we wait?', '€2,050')).toEqual({ backed: true, notes: [['Harbor Print', '€1,870 if we confirm by Friday, €2,050 after.']] });
  });

  it('a note found by meaning backs an answer though it shares no word with the question', () => {
    const notes = [{ title: 'Budget call', text: 'Maya books the villa in Lucca.' }];
    expect(evidence('Where is the retreat?', 'In Lucca.', notes).backed).toBe(false);
    expect(evidence('Where is the retreat?', 'In Lucca.', [{ ...notes[0], near: true }])).toEqual({ backed: true, notes: [{ note: 0, lines: ['Maya books the villa in Lucca.'], words: ['Lucca'] }] });
  });

  it('reads a number written the way of another language as the same number', () => {
    expect(shown('Quanto costa la brochure?', 'La brochure costa 1.870 euro.').notes[0]).toEqual(['Harbor Print', '€1,870 if we confirm by Friday, €2,050 after.']);
  });

  it('gives each part of a longer answer its own line, notes in the answer\'s order', () => {
    expect(shown('What about the brochure and the venue?', 'Tobias needs CMYK files.\n- Maya books by 20 February\n- The budget is €5,400')).toEqual({
      backed: true,
      notes: [['Harbor Print', 'Tobias needs the files in CMYK.'], ['Budget call', 'Maya books the venue by 20 February.', 'The offsite budget is €5,400 for twelve people.']],
    });
  });

  it('puts the line under a made-up answer, where it shows what the note really says', () => {
    expect(shown('How old is Miso?', 'Miso is 4.8.')).toEqual({ backed: true, notes: [['Vet visit', 'Miso weighs 4.8 kg.']] });
  });

  it('says the lines are only the closest when the answer is that the notes don\'t say', () => {
    const { backed, notes } = shown('Who pays for the brochure?', 'The notes do not say who pays for the brochure.');
    expect(backed).toBe(false);
    expect(notes[0][0]).toBe('Harbor Print');
  });

  it('says so too when the answer\'s words are in a note about something else', () => {
    const { backed, notes } = shown('How much did the welcome email cost?', 'It cost €1,870.');
    expect(backed).toBe(false);
    expect(notes[0]).toEqual(['Harbor Print', '€1,870 if we confirm by Friday, €2,050 after.']);
  });

  it('keeps a note the model named, though the answer is in another language', () => {
    expect(shown('What day do the movers come?', 'On Saturday.', [3])).toEqual({ backed: true, notes: [['Trasloco']] });
  });

  it('marks the words the line shares with the answer; with the question, when the answer has none there', () => {
    expect(evidence('Who books the venue?', 'Maya books it by 20 February', NOTES).notes[0].words).toEqual(['Maya', '20', 'February']);
    expect(evidence('Who books the venue?', 'The notes do not say.', NOTES).notes[0].words).toEqual(['books', 'venue']);
  });

  it('has nothing to show when no word is shared, or there is no note', () => {
    expect(shown('Where is the key?', 'Under the mat.')).toEqual({ backed: false, notes: [] });
    expect(evidence('Who?', 'Maya', [])).toEqual({ backed: false, notes: [] });
    expect(evidence('Who books the venue?', 'Maya', NOTES, [9, -1]).notes).toHaveLength(1);
  });
});
