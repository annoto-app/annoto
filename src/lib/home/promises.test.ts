import { describe, expect, it } from 'vitest';
import { askData, feed, obj, type } from './fixtures';
import { fullName, localSnapshot, LOCAL_SOURCE, noteOf, promiseInputs, promiseNote, promisesDue, type FoundPromise, type PromiseNote } from './promises';

const meetingType = type('meeting', 'Meeting', [{ id: 'date', name: 'Date', kind: 'date' }, { id: 'people', name: 'People', kind: 'object' }]);
const personType = type('person', 'Person');
const types = [meetingType, personType, type('page', 'Page')];
const objects = [
  obj('m1', 'meeting', ' Budget call ', { date: '2026-12-03', people: ['p1', 'p2', 'gone'] }),
  obj('p1', 'person', 'Sara Lindqvist'),
  obj('p2', 'person', 'Marco Bellini'),
  obj('n1', 'page', 'Thoughts'),
  obj('d1', 'daily', '2026-12-04'),
];
const NOTE: PromiseNote = { id: 'm1', title: 'Budget call', day: '2026-12-03', people: ['Sara Lindqvist', 'Marco Bellini'] };
const NOW = '2026-12-05T10:00:00.000Z';

const mine = (who: string, what: string, extra: Partial<FoundPromise> = {}): FoundPromise => ({ direction: 'mine', who, what, due: null, quote: null, ...extra });
const ids = () => { let n = 0; return () => `id${++n}`; };
const local = (id: string, noteId: string, who: string, title: string, extra: Parameters<typeof feed>[2] = {}) =>
  feed(id, askData({ noteId }), { source: LOCAL_SOURCE, externalId: `${noteId}:${id}`, who, title, ...extra });

describe('promiseNote', () => {
  it('a Meeting note: its Date and the people it links, by title', () => {
    expect(promiseNote(objects, types, 'm1')).toEqual({ ...NOTE, persons: ['Sara Lindqvist', 'Marco Bellini'] });
  });

  it('another note: the day it was made and nobody; a missing note is null', () => {
    expect(promiseNote(objects, types, 'n1')).toEqual({ id: 'n1', title: 'Thoughts', day: '2026-01-01', people: [], persons: ['Sara Lindqvist', 'Marco Bellini'] });
    expect(promiseNote(objects, types, 'nope')).toBeNull();
    // A Daily note's title is its day.
    expect(promiseNote(objects, types, 'd1')?.day).toBe('2026-12-04');
  });
});

describe('fullName', () => {
  it('a linked person by full name or by a first name only they have; nobody when none or several fit', () => {
    expect(fullName('sara lindqvist', NOTE.people)).toBe('Sara Lindqvist');
    expect(fullName('Sara', NOTE.people)).toBe('Sara Lindqvist');
    expect(fullName(' Ines ', NOTE.people)).toBeNull();
    expect(fullName('Sara Rossi', NOTE.people)).toBeNull();
    expect(fullName('Sara', [...NOTE.people, 'Sara Rossi'])).toBeNull();
  });
});

describe('promiseInputs', () => {
  it('what the person promised becomes an ask from that person, found in the note; what others promised is owed by them', () => {
    const found = [mine('Sara', 'Send the budget draft', { due: '2026-12-05', quote: 'send Sara the budget draft' }), { ...mine('Marco', 'Send the quote'), direction: 'theirs' as const }];
    const [input, owed] = promiseInputs(found, NOTE, [], NOW, ids());
    expect(owed).toMatchObject({ externalId: 'm1:id2', who: 'Marco Bellini', title: 'Send the quote', rank: 1, data: { kind: 'owed', noteId: 'm1' } });
    expect(input).toEqual({
      externalId: 'm1:id1', title: 'Send the budget draft', who: 'Sara Lindqvist', where: 'Budget call', url: null, urgency: 'later', rank: 0,
      occurredAt: NOW, lastActivityAt: NOW, due: '2026-12-05',
      data: { kind: 'ask', whoOrg: null, related: [], askedAt: NOW, excerpt: 'send Sara the budget draft', projectId: null, projectName: null, noteId: 'm1' },
    });
  });

  it('a name the note’s people don’t explain is looked up among every Person note, else kept as written', () => {
    const daily: PromiseNote = { id: 'd1', title: '2026-12-04', day: '2026-12-04', people: [], persons: ['Sara Lindqvist', 'Ines Moreau', 'Ines Park'] };
    const [sara, ines] = promiseInputs([mine('Sara', 'Send the draft'), mine('Ines', 'Call back')], daily, [], NOW, ids());
    expect(sara.who).toBe('Sara Lindqvist');
    expect(ines.who).toBe('Ines');
  });

  it('found again in other words, a promise keeps its id and when it was first found, done or not; each stored one once', () => {
    const stored = [
      local('a', 'm1', 'Sara Lindqvist', 'Send the budget draft', { status: 'dismissed', occurredAt: '2026-12-03T10:00:00.000Z' }),
      local('b', 'm2', 'Sara Lindqvist', 'Send the budget draft'),
    ];
    const found = [mine('Sara', 'Send Sara the draft of the budget'), mine('Sara', 'Send the budget draft again')];
    const [again, twice] = promiseInputs(found, NOTE, stored, NOW, ids());
    expect(again.externalId).toBe('m1:a');
    expect(again.occurredAt).toBe('2026-12-03T10:00:00.000Z');
    expect(twice.externalId).toBe('m1:id1');
  });

  it('the same words to someone else, or the other way round, are another promise', () => {
    const stored = [local('a', 'm1', 'Marco Bellini', 'Send the budget draft')];
    expect(promiseInputs([mine('Sara', 'Send the budget draft')], NOTE, stored, NOW, ids())[0].externalId).toBe('m1:id1');
    const theirs: FoundPromise = { ...mine('Marco', 'Send the budget draft'), direction: 'theirs' };
    expect(promiseInputs([theirs], NOTE, stored, NOW, ids())[0].externalId).toBe('m1:id1');
  });
});

describe('localSnapshot', () => {
  it('keeps the other notes’ open promises as they are and replaces this note’s', () => {
    const stored = [
      local('a', 'm1', 'Sara Lindqvist', 'Old one'),
      local('b', 'm2', 'Marco Bellini', 'Call back', { due: '2026-12-09', snoozedUntil: '2026-12-06T08:00:00.000Z' }),
      local('c', 'm2', 'Marco Bellini', 'Closed', { status: 'dismissed' }),
      feed('s', askData(), { who: 'Jordan Blake' }),
    ];
    const incoming = promiseInputs([mine('Sara', 'Send the draft')], NOTE, stored, NOW, ids());
    const snapshot = localSnapshot(stored, 'm1', incoming);
    expect(snapshot.map((i) => i.externalId)).toEqual(['m2:b', 'm1:id1']);
    expect(snapshot[0]).toMatchObject({ title: 'Call back', due: '2026-12-09', who: 'Marco Bellini' });
  });
});

describe('noteOf', () => {
  it('the note of a promise row; nothing for an ask from an AI', () => {
    expect(noteOf(local('a', 'm1', 'Sara', 'x'))).toBe('m1');
    expect(noteOf(feed('s', askData({ noteId: 'm1' })))).toBeNull();
  });
});

describe('promisesDue', () => {
  const p = (id: string, extra: Parameters<typeof feed>[2]) => feed(id, askData(), { source: LOCAL_SOURCE, ...extra });
  it('counts open promises of yours due today or before, not snoozed, and the late ones', () => {
    const today = '2026-12-05';
    const now = new Date(`${today}T10:00:00`);
    const items = [
      p('a', { due: today }),
      p('b', { due: '2026-12-03' }),
      p('c', { due: '2026-12-06' }),
      p('d', { due: today, status: 'dismissed' }),
      p('e', { due: today, snoozedUntil: new Date(`${today}T12:00:00`).toISOString() }),
      feed('f', askData(), { due: today }),
      feed('g', askData({ kind: 'owed' }), { source: LOCAL_SOURCE, due: today }),
    ];
    expect(promisesDue(items, today, now)).toEqual({ due: 2, late: 1 });
  });
});
