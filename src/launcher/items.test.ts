import { describe, it, expect } from 'vitest';
import type { CalendarView } from '../lib/calendar/client';
import type { Occurrence } from '../lib/calendar/types';
import { upcoming } from '../lib/launcher/events';
import type { LauncherHit } from '../lib/launcher/bridge';
import { actionVerb, homeSections, resultSections, type Item } from './items';

const NOW = new Date(2026, 9, 19, 10, 0); // a Monday
const CALENDARS: CalendarView[] = [{ id: 'work', name: 'Work', color: 'blue', host: 'calendar.example.com', address: null }];
const occ = (title: string, day: number, h: number, names: string[] = []): Occurrence => ({
  key: title, calendarId: 'work', start: new Date(2026, 9, day, h).toISOString(), end: new Date(2026, 9, day, h + 1).toISOString(), allDay: false,
  title, location: null, description: null, attendees: names.map((name) => ({ name, email: null })), videoUrl: null,
});
const EVENTS = upcoming({
  '2026-10-19': [occ('Design sync', 19, 11, ['Ada Lovelace']), occ('Lunch', 19, 13), occ('Budget review', 19, 15), occ('Retro', 19, 17)],
  '2026-10-20': [occ('Weekly planning', 20, 9)],
}, CALENDARS, NOW);
const hit = (title: string, extra: Partial<LauncherHit> = {}): LauncherHit => ({ objectId: title, title, icon: null, color: null, meta: '', ...extra });

const name = (i: Item): string => {
  switch (i.kind) {
    case 'event': return i.event.row.occ.title;
    case 'place': return i.place.label;
    case 'object': return i.hit.title;
    case 'command': return i.command;
    default: return i.kind;
  }
};
const shape = (sections: { label: string; items: Item[] }[]) => Object.fromEntries(sections.map((s) => [s.label, s.items.map(name)]));
const results = (q: string, hits: LauncherHit[] = []) => resultSections(q, hits, EVENTS, NOW);
const first = (q: string, hits: LauncherHit[] = []) => results(q, hits)[0].items[0];

describe('homeSections', () => {
  it("shows the next three events, then today's note and the recent objects", () => {
    expect(shape(homeSections({ events: EVENTS, recent: [hit('Roadmap')] }, NOW))).toEqual({
      'Up next': ['Design sync', 'Lunch', 'Budget review'],
      'Go to': ['Daily note', 'Roadmap'],
    });
  });

  it("starts at today's note without a calendar", () => {
    expect(shape(homeSections({ events: [], recent: [] }, NOW))).toEqual({ 'Go to': ['Daily note'] });
  });
});

describe('resultSections', () => {
  it('"today" goes to today\'s note, with the day\'s events under it', () => {
    expect(first('today')).toMatchObject({ kind: 'place', place: { target: { kind: 'day', date: '2026-10-19' } } });
    expect(shape(results('today')).Events).toEqual(['Design sync', 'Lunch', 'Budget review', 'Retro']);
  });

  it('"tomorrow" goes to that day', () => {
    expect(first('tomorrow')).toMatchObject({ kind: 'place', place: { target: { kind: 'day', date: '2026-10-20' } } });
    expect(shape(results('tomorrow')).Events).toEqual(['Weekly planning']);
  });

  it('a note whose title holds the words leads: Enter opens it, and capturing comes last', () => {
    const sections = results('road', [hit('Roadmap')]);
    expect(sections.map((s) => s.label)).toEqual(['Objects', 'Actions']);
    expect(sections.at(-1)?.items.at(-1)).toEqual({ kind: 'capture', text: 'road' });
  });

  it('a note that only mentions the words does not: Enter captures', () => {
    expect(results('buy milk', [hit('Groceries', { snippet: 'buy milk and bread' })]).map((s) => s.label)).toEqual(['Actions', 'Objects']);
    expect(first('buy milk')).toEqual({ kind: 'capture', text: 'buy milk' });
  });

  it('the exact title comes before the longer ones', () => {
    expect(shape(results('roadmap ', [hit('Roadmap 2027'), hit('Roadmap')])).Objects).toEqual(['Roadmap', 'Roadmap 2027']);
  });

  it('the titles come before the notes that only say the words, whatever the search ranks first', () => {
    expect(first('road', [hit('Groceries', { snippet: 'on the road' }), hit('Roadmap')])).toMatchObject({ hit: { title: 'Roadmap' } });
  });

  it('an event with that name leads a note that only mentions it', () => {
    expect(results('design', [hit('Groceries', { snippet: 'after the design sync' })]).map((x) => x.label)).toEqual(['Events', 'Objects', 'Actions']);
  });

  it('finds an event by its title or by who is in it, after the objects', () => {
    expect(shape(results('budget')).Events).toEqual(['Budget review']);
    expect(results('ada', [hit('Ada Lovelace')]).map((s) => s.label)).toEqual(['Objects', 'Events', 'Actions']);
  });

  it('Enter joins no call for words that name none: a start that is too short, or someone who will be there', () => {
    for (const q of ['d', 'sy', 'ad', 'love']) expect(results(q)[0].items[0]).toEqual({ kind: 'capture', text: q });
    expect(shape(results('love')).Events).toEqual(['Design sync']);
    expect(first('sync')).toMatchObject({ kind: 'event' });
  });

  it('an event with the words in its title comes before a nearer one with someone of that name', () => {
    const events = upcoming({ '2026-10-19': [occ('Design sync', 19, 11, ['Ada Lovelace']), occ('Ada review', 19, 15)] }, CALENDARS, NOW);
    expect(shape(resultSections('ada', [], events, NOW)).Events).toEqual(['Ada review', 'Design sync']);
  });

  it('"meetings" lists what is ahead first', () => {
    expect(results('meetings', [hit('Meetings with Ada')])[0]).toMatchObject({ label: 'Events' });
    expect(shape(results('meetings')).Events).toHaveLength(5);
  });

  it('a tool is run by its name, and a word in passing captures', () => {
    expect(first('screens')).toMatchObject({ kind: 'command', command: 'screenshot' });
    expect(first('an')).toEqual({ kind: 'capture', text: 'an' });
  });

  it('a web link is saved as a link, whatever else is found', () => {
    expect(first('https://example.com/a', [hit('https://example.com/a')])).toEqual({ kind: 'link', url: 'https://example.com/a' });
    expect(first('https://example.com and more').kind).toBe('capture');
  });

  it('signs alone match no title', () => {
    expect(first('??', [hit('Roadmap')])).toEqual({ kind: 'capture', text: '??' });
  });
});

describe('actionVerb', () => {
  it('says what Enter does', () => {
    expect(actionVerb({ kind: 'object', hit: hit('Roadmap') }, NOW)).toBe('Open');
    expect(actionVerb({ kind: 'link', url: 'https://a.b' }, NOW)).toBe('Save');
    expect(actionVerb({ kind: 'event', event: EVENTS[0] }, NOW)).toBe('Notes');
    expect(actionVerb({ kind: 'event', event: EVENTS[1] }, NOW)).toBe('Open');
  });
});
