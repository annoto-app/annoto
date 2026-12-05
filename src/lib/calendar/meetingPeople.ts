import type { AnnotoObject } from '../../types/domain';
import type { Attendee } from './types';

/**
 * Who a meeting's attendees are among the person's Person notes (spec 2026-10-19 meeting people §4.2):
 * sure, a doubt with its candidates, or someone new. Pure; proposals are worked out each time a
 * note is shown, never stored.
 */

/** What Annoto remembers (spec §4.4). Keys from attendeeKey(). */
export interface AttendeeMemory {
  /** key → the Person note it is. */
  is: Record<string, string>;
  /** key → refused Person ids; '' = "new person". */
  refused: Record<string, string[]>;
  /** Meeting note id → keys left out of it. */
  leftOut: Record<string, string[]>;
}

export const EMPTY_MEMORY: AttendeeMemory = { is: {}, refused: {}, leftOut: {} };

/** A doubt lists at most this many candidates. */
const MAX_CANDIDATES = 3;
const NEW_PERSON = '';

/** A name to compare: accents stripped, lower-case, spaces collapsed. "Zoë  DE LEÓN" → "zoe de leon". */
export function nameKey(name: string): string {
  return name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');
}

/** What the memory is keyed by: the email, else the name for events cached before emails were kept. */
export function attendeeKey(a: Attendee): string {
  return a.email ?? `name:${nameKey(a.name)}`;
}

/**
 * Address → the one Person note holding it in a property (the starter type's Email), lower-case.
 * An address two notes hold is left out: that is a doubt, not a match.
 */
function emailHolders(persons: AnnotoObject[]): Map<string, string> {
  const seen = new Map<string, string | null>();
  for (const p of persons) {
    for (const v of Object.values(p.properties ?? {})) {
      if (typeof v !== 'string' || !v.includes('@')) continue;
      const email = v.trim().toLowerCase();
      seen.set(email, seen.has(email) && seen.get(email) !== p.id ? null : p.id);
    }
  }
  return new Map([...seen].filter((e): e is [string, string] => e[1] !== null));
}

export type Match ={ kind: 'sure'; personId: string } | { kind: 'doubt'; candidates: string[] } | { kind: 'new' } | { kind: 'none' };

/** One Match per attendee, in order. `persons` are the Person notes. */
export function matchAttendees(attendees: Attendee[], persons: AnnotoObject[], memory: AttendeeMemory): Match[] {
  const ids = new Set(persons.map((p) => p.id));
  const oldestFirst = [...persons].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const titles = new Map(persons.map((p) => [p.id, nameKey(p.title)]));
  const sameName = new Map<string, number>();
  for (const a of attendees) sameName.set(nameKey(a.name), (sameName.get(nameKey(a.name)) ?? 0) + 1);
  const holders = emailHolders(persons);

  const first = attendees.map((a): Match => {
    const key = attendeeKey(a);
    const refused = new Set(memory.refused[key] ?? []);
    const remembered = memory.is[key];
    if (remembered && ids.has(remembered) && !refused.has(remembered)) return { kind: 'sure', personId: remembered };
    const holder = a.email ? holders.get(a.email) : undefined;
    if (holder && !refused.has(holder)) return { kind: 'sure', personId: holder };

    const name = nameKey(a.name);
    const pool = oldestFirst.filter((p) => !refused.has(p.id));
    const full = name.includes(' ');
    const candidates = pool
      .filter((p) => (full ? titles.get(p.id) === name : titles.get(p.id)!.split(' ')[0] === name))
      .map((p) => p.id);
    if (full && candidates.length === 1 && sameName.get(name) === 1) return { kind: 'sure', personId: candidates[0] };
    if (candidates.length > 0) return { kind: 'doubt', candidates };
    return refused.has(NEW_PERSON) ? { kind: 'none' } : { kind: 'new' };
  });

  // Someone another attendee surely is cannot also be this one's doubt; with no one left, it is someone new.
  const taken = new Set(first.flatMap((m) => (m.kind === 'sure' ? [m.personId] : [])));
  return first.map((m, i): Match => {
    if (m.kind !== 'doubt') return m;
    const left = m.candidates.filter((id) => !taken.has(id)).slice(0, MAX_CANDIDATES);
    if (left.length > 0) return { kind: 'doubt', candidates: left };
    return (memory.refused[attendeeKey(attendees[i])] ?? []).includes(NEW_PERSON) ? { kind: 'none' } : { kind: 'new' };
  });
}

export type Proposal =
  /** The "+" chip: known, not in People yet. */
  | { kind: 'known'; attendee: Attendee; personId: string }
  /** One "?" chip per candidate. */
  | { kind: 'doubt'; attendee: Attendee; personId: string }
  /** "Name ?": no Person note yet. */
  | { kind: 'new'; attendee: Attendee };

/**
 * What a Meeting note's People field proposes: never the person (`self`), an attendee left out of
 * this note, or one already linked (`linked`, the field's value).
 */
export function proposalsFor(noteId: string, attendees: Attendee[], persons: AnnotoObject[], linked: string[], memory: AttendeeMemory, self: Set<string>): Proposal[] {
  const others = attendees.filter((a) => !a.email || !self.has(a.email));
  const leftOut = new Set(memory.leftOut[noteId] ?? []);
  const inField = new Set(linked);
  const matches = matchAttendees(others, persons, memory);
  return others.flatMap((attendee, i): Proposal[] => {
    if (leftOut.has(attendeeKey(attendee))) return [];
    const m = matches[i];
    if (m.kind === 'sure') return inField.has(m.personId) ? [] : [{ kind: 'known', attendee, personId: m.personId }];
    if (m.kind === 'doubt') return m.candidates.some((id) => inField.has(id)) ? [] : m.candidates.map((personId) => ({ kind: 'doubt', attendee, personId }));
    return m.kind === 'new' ? [{ kind: 'new', attendee }] : [];
  });
}
