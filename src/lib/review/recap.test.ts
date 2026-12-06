import { describe, expect, it } from 'vitest';
import type { TaskItem } from '../tasks/types';
import { recapNotes, recapQuestion, type RecapInput } from './recap';

const task = (text: string, sourceTitle = 'Offsite'): TaskItem => ({
  taskId: text, objectId: 'n1', text, state: 'open', date: '2026-12-02', kind: 'todo', sourceTitle, sourceTypeId: 'page',
});
const input = (extra: Partial<RecapInput> = {}): RecapInput => ({
  range: 'Nov 30 – Dec 6, 2026', tasks: { done: [], overdue: [], open: [] }, meetings: [], people: [], created: [], edited: [], ...extra,
});

describe('the recap', () => {
  it('asks for one short paragraph about the week', () => {
    expect(recapQuestion('Nov 30 – Dec 6, 2026')).toMatch(/^Recap my week of Nov 30 – Dec 6, 2026 in one short paragraph/);
  });

  it('gives the model the week’s sections as notes, leaving the empty ones out', () => {
    const notes = recapNotes(input({
      tasks: { done: [{ task: task('Stretch', 'Morning routine'), times: 3 }], overdue: [task('Book the venue')], open: [] },
      meetings: [{ title: 'Budget review', when: 'Thu 11:00', summary: 'Ines owns the budget.' }, { title: 'Coffee', when: 'Tue', summary: null }],
      people: ['Ines Park', 'Noor Haddad'],
      created: ['Garden plan'],
      edited: [{ title: 'Offsite', days: 3 }],
    }));
    expect(notes).toEqual([
      { title: 'To-dos done this week', text: '- Stretch (in Morning routine, done 3 times)' },
      { title: 'Overdue to-dos of this week', text: '- Book the venue (in Offsite)' },
      { title: 'Meetings this week', text: '- Thu 11:00: Budget review. Summary: Ines owns the budget.\n- Tue: Coffee' },
      { title: 'People met this week', text: 'Ines Park, Noor Haddad' },
      { title: 'Notes', text: '- New: Garden plan\n- Edited on 3 days: Offsite' },
    ]);
    expect(recapNotes(input())).toEqual([]);
  });

  it('reads the week’s promises as one note, after the meetings', () => {
    const notes = recapNotes(input({
      meetings: [{ title: 'Budget review', when: 'Thu', summary: null }],
      people: ['Maya Chen'],
      promises: { open: ['Send the final headcount to Maya Chen, due Sat, Dec 7'], kept: ['Share the slides to Ines'], owed: ['Book the train from Sam Lee'] },
    }));
    expect(notes.map((n) => n.title)).toEqual(['Meetings this week', 'Promises', 'People met this week']);
    expect(notes[1].text).toBe('- Still mine to keep: Send the final headcount to Maya Chen, due Sat, Dec 7\n- Kept: Share the slides to Ines\n- Still owed to me: Book the train from Sam Lee');
    expect(recapQuestion('Nov 30 – Dec 6, 2026')).toContain('which promises were kept');
  });

  it('stays inside what the model takes: long lists counted, long sections split, eight notes at most', () => {
    const many = Array.from({ length: 30 }, (_, i) => task(`To-do ${i}`));
    const [done] = recapNotes(input({ tasks: { done: many.map((t) => ({ task: t, times: 1 })), overdue: [], open: [] } }));
    expect(done.text.split('\n')).toHaveLength(21);
    expect(done.text.endsWith('- and 10 more')).toBe(true);

    const summary = 'A long summary sentence. '.repeat(50); // ~1,250 characters each
    const meetings = Array.from({ length: 12 }, (_, i) => ({ title: `Meeting ${i}`, when: 'Mon', summary }));
    const notes = recapNotes(input({ meetings, people: ['Ines Park'] }));
    expect(notes).toHaveLength(8);
    expect(notes.every((n) => n.text.length <= 1400)).toBe(true);
    expect(notes.every((n) => n.title === 'Meetings this week')).toBe(true);
  });
});
