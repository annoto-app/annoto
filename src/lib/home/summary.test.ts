import { describe, it, expect } from 'vitest';
import { homeSummary, summaryParts } from './summary';

describe('homeSummary', () => {
  it('says the day in one sentence, omitting zero parts', () => {
    expect(homeSummary({ events: 2, tasks: 5, overdue: 2, people: 4 })).toBe('2 events, 5 tasks (2 overdue) and 4 people waiting on you.');
    expect(homeSummary({ events: 1, tasks: 0, overdue: 0, people: 1 })).toBe('1 event and 1 person waiting on you.');
    expect(homeSummary({ events: 0, tasks: 3, overdue: 0, people: 0 })).toBe('3 tasks.');
    expect(homeSummary({ events: 0, tasks: 1, overdue: 1, people: 0 })).toBe('1 task (1 overdue).');
  });

  it('has a sentence for an empty day', () => {
    expect(homeSummary({ events: 0, tasks: 0, overdue: 0, people: 0 })).toBe('Nothing scheduled and nobody waiting.');
  });

  it('without calendars (the web app) an empty day does not claim there are no meetings', () => {
    expect(homeSummary({ events: 0, tasks: 0, overdue: 0, people: 0, calendars: false })).toBe('Nothing in your notes for today and nobody waiting.');
  });

  it('with meetings today, names them and the next start instead of events', () => {
    expect(homeSummary({ events: 1, meetings: 4, nextAt: '11:00', tasks: 1, overdue: 0, people: 6 })).toBe('4 meetings (next at 11:00), 1 task and 6 people waiting on you.');
    expect(homeSummary({ events: 0, meetings: 1, nextAt: null, tasks: 0, overdue: 0, people: 0 })).toBe('1 meeting.');
    expect(homeSummary({ events: 2, meetings: 0, nextAt: null, tasks: 0, overdue: 0, people: 0 })).toBe('2 events.');
  });

  it('counts the promises due today, saying how many are late, before the people waiting', () => {
    expect(homeSummary({ events: 0, tasks: 2, overdue: 0, people: 3, promises: 1 })).toBe('2 tasks, 1 promise due today and 3 people waiting on you.');
    expect(homeSummary({ events: 0, tasks: 0, overdue: 0, people: 0, promises: 2, latePromises: 1 })).toBe('2 promises due (1 late).');
    expect(summaryParts({ events: 0, tasks: 0, overdue: 0, people: 0, promises: 1 })).toEqual([{ text: '1 promise due today', opens: 'waiting' }]);
  });

  it("says where each part leads: meetings and events to today's note, tasks to Today, people to the waiting list", () => {
    expect(summaryParts({ events: 0, meetings: 2, nextAt: '09:30', tasks: 3, overdue: 1, people: 2 })).toEqual([
      { text: '2 meetings (next at 09:30)', opens: 'day' },
      { text: '3 tasks (1 overdue)', opens: 'today' },
      { text: '2 people waiting on you', opens: 'waiting' },
    ]);
    expect(summaryParts({ events: 1, tasks: 0, overdue: 0, people: 0 })).toEqual([{ text: '1 event', opens: 'day' }]);
    expect(summaryParts({ events: 0, tasks: 0, overdue: 0, people: 0 })).toEqual([]);
  });

  it('after some meetings are over, counts what is left', () => {
    expect(homeSummary({ events: 0, meetings: 1, met: true, nextAt: '17:00', tasks: 0, overdue: 0, people: 0 })).toBe('1 meeting left (next at 17:00).');
    expect(homeSummary({ events: 0, meetings: 0, met: true, tasks: 2, overdue: 0, people: 0 })).toBe('2 tasks.');
    expect(homeSummary({ events: 0, meetings: 0, met: true, tasks: 0, overdue: 0, people: 0 })).toBe('Nothing left for today and nobody waiting.');
  });
});
