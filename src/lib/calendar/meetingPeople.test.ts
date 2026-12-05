import { describe, it, expect } from 'vitest';
import type { AnnotoObject } from '../../types/domain';
import type { Attendee } from './types';
import { EMPTY_MEMORY, attendeeKey, matchAttendees, nameKey, proposalsFor } from './meetingPeople';

const person = (id: string, title: string, createdAt = '2026-01-01') => ({ id, title, typeId: 'person', createdAt, updatedAt: createdAt }) as AnnotoObject;
const att = (name: string, email: string | null = null): Attendee => ({ name, email });
const PERSONS = [person('mg', 'Michael Grant'), person('jr', 'Sam Rivera'), person('mr', 'Michael Ross', '2026-02-01')];

describe('meeting people', () => {
  it('a remembered email is sure; a full name on exactly one note is sure; a first name is a doubt with its candidates, oldest first', () => {
    const memory = { ...EMPTY_MEMORY, is: { 'tom@x.org': 'jr' } };
    expect(matchAttendees([att('Tom', 'tom@x.org'), att('Sam Rivera', 'sam@x.org'), att('Michael', 'm@x.org'), att('Zoe', 'z@x.org')], PERSONS, memory)).toEqual([
      { kind: 'sure', personId: 'jr' }, { kind: 'sure', personId: 'jr' }, { kind: 'doubt', candidates: ['mg', 'mr'] }, { kind: 'new' },
    ]);
  });

  it('an email one Person note holds is sure, unless refused; an email two notes hold decides nothing', () => {
    const withEmail = (p: AnnotoObject, email: string) => ({ ...p, properties: { e: email } }) as AnnotoObject;
    const persons = [withEmail(PERSONS[0], ' MG@x.org'), withEmail(PERSONS[1], 'team@x.org'), withEmail(PERSONS[2], 'team@x.org')];
    expect(matchAttendees([att('Mike', 'mg@x.org'), att('Team', 'team@x.org')], persons, EMPTY_MEMORY)).toEqual([{ kind: 'sure', personId: 'mg' }, { kind: 'new' }]);
    expect(matchAttendees([att('Mike', 'mg@x.org')], persons, { ...EMPTY_MEMORY, refused: { 'mg@x.org': ['mg'] } })).toEqual([{ kind: 'new' }]);
  });

  it('two attendees with the same name and different emails are both doubts', () => {
    expect(matchAttendees([att('Sam Rivera', 'a@x.org'), att('Sam Rivera', 'b@x.org')], PERSONS, EMPTY_MEMORY).map((m) => m.kind)).toEqual(['doubt', 'doubt']);
  });

  it('accents, case and spaces do not matter', () => {
    expect(nameKey('  Zoë   DE LEÓN ')).toBe(nameKey('Zoe De Leon'));
  });

  it('a remembered email whose note was deleted falls back to the name rules', () => {
    expect(matchAttendees([att('Sam Rivera', 'j@x.org')], PERSONS, { ...EMPTY_MEMORY, is: { 'j@x.org': 'gone' } })).toEqual([{ kind: 'sure', personId: 'jr' }]);
  });

  it('a refused candidate is not proposed again, and a refused new person not at all', () => {
    const memory = { ...EMPTY_MEMORY, refused: { 'm@x.org': ['mg'], 'z@x.org': [''] } };
    expect(matchAttendees([att('Michael', 'm@x.org'), att('Zoe', 'z@x.org')], PERSONS, memory)).toEqual([{ kind: 'doubt', candidates: ['mr'] }, { kind: 'none' }]);
  });

  it('proposals: known for the sure ones not linked, one ? per candidate, a new person; never the person, a left-out key, or someone already linked', () => {
    const memory = { ...EMPTY_MEMORY, leftOut: { n1: ['out@x.org'] } };
    const list = proposalsFor('n1', [att('Alex', 'me@x.org'), att('Sam Rivera', 'j@x.org'), att('Michael', 'm@x.org'), att('Zoe', 'z@x.org'), att('Out', 'out@x.org')], PERSONS, [], memory, new Set(['me@x.org']));
    expect(list.map((p) => [p.kind, p.attendee.name, 'personId' in p ? p.personId : null])).toEqual([
      ['known', 'Sam Rivera', 'jr'], ['doubt', 'Michael', 'mg'], ['doubt', 'Michael', 'mr'], ['new', 'Zoe', null],
    ]);
    expect(proposalsFor('n1', [att('Sam Rivera', 'j@x.org'), att('Michael', 'm@x.org')], PERSONS, ['jr', 'mr'], EMPTY_MEMORY, new Set())).toEqual([]);
  });

  it("a doubt never offers someone who is another attendee's sure match; with no one left it is a new person", () => {
    const both = [att('Michael Grant', 'mg@x.org'), att('Michael', 'michael@x.org')];
    expect(matchAttendees(both, PERSONS, EMPTY_MEMORY)).toEqual([{ kind: 'sure', personId: 'mg' }, { kind: 'doubt', candidates: ['mr'] }]);
    expect(proposalsFor('n1', both, PERSONS, ['mg'], EMPTY_MEMORY, new Set()).map((p) => [p.kind, 'personId' in p ? p.personId : null])).toEqual([['doubt', 'mr']]);
    expect(matchAttendees(both, [person('mg', 'Michael Grant')], EMPTY_MEMORY)).toEqual([{ kind: 'sure', personId: 'mg' }, { kind: 'new' }]);
  });

  it('an attendee with no email is keyed by name', () => {
    expect(attendeeKey(att('Sam Rívera'))).toBe('name:sam rivera');
  });
});
