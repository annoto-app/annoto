// Promises from your notes (docs/home.md#promises-from-your-notes): what the writing model on this computer found
// in a note (src-tauri/src/listen/promises.rs) becomes rows of the Home's feed, under a source of Annoto's own.
// A row is a proposal: it becomes a to-do only when the person says so (T or ⋯ on the row).
import type { AnnotoObject, ObjectType } from '../../types/domain';
import { isThread, type FeedItem, type FeedItemInput } from '../feed/types';
import { findMeetingType, findPersonType, peopleDefOf } from '../calendar/meetingNotes';
import { nameKey } from '../calendar/meetingPeople';
import { isoDayOf } from '../date/day';

/** The feed source of what Annoto finds in the person's notes. No AI client may write it (lib/mcp/tools.ts). */
export const LOCAL_SOURCE = 'annoto';

/** One promise as promises.rs returns it: `mine` = the person owes `who`; `theirs` = `who` owes the person. */
export interface FoundPromise {
  direction: 'mine' | 'theirs';
  who: string;
  what: string;
  due: string | null;
  quote: string | null;
}

/** The note promises are looked for in, as the model is told about it. */
export interface PromiseNote {
  id: string;
  title: string;
  /** The note's day, YYYY-MM-DD: "Friday" in it counts from here. */
  day: string;
  /** The Person notes it links in its People property, by title: the model is told about them. */
  people: string[];
  /** Every Person note's title, for a name the note's people don't explain ("Sara" in a Daily note). */
  persons?: string[];
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** The note a promise row was found in; null for anything else. */
export function noteOf(item: FeedItem): string | null {
  return item.source === LOCAL_SOURCE && isThread(item.data) ? item.data.noteId : null;
}
/** Two wordings of one promise share at least this share of their words. */
const SAME_WORDS = 0.5;

const idsIn = (value: unknown): string[] => (Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string') : []);

/** A note as promises are looked for in it: a Meeting note's day is its Date, its people its People; a Daily note's day its title. */
export function promiseNote(objects: AnnotoObject[], types: ObjectType[], noteId: string): PromiseNote | null {
  const note = objects.find((o) => o.id === noteId);
  if (!note) return null;
  const meeting = findMeetingType(types);
  const isMeeting = meeting?.id === note.typeId;
  const dateDef = isMeeting ? meeting.properties.find((p) => p.kind === 'date') : undefined;
  const date = dateDef ? note.properties?.[dateDef.id] : null;
  const peopleDef = isMeeting ? peopleDefOf(meeting, types) : undefined;
  const byId = new Map(objects.map((o) => [o.id, o]));
  const people = peopleDef ? idsIn(note.properties?.[peopleDef.id]).flatMap((id) => byId.get(id)?.title.trim() || []) : [];
  const personType = findPersonType(types);
  const persons = personType ? objects.filter((o) => o.typeId === personType.id).map((o) => o.title.trim()).filter(Boolean) : [];
  return {
    id: note.id,
    title: note.title.trim() || 'Untitled',
    // A Meeting's Date; a Daily note's title is its day; else the day it was made.
    day: typeof date === 'string' && DAY_RE.test(date.slice(0, 10)) ? date.slice(0, 10) : DAY_RE.test(note.title) ? note.title : isoDayOf(new Date(note.createdAt)),
    people,
    persons,
  };
}

/**
 * The person a promise is filed under, among `people`: the one the model named in full, or the only one with the
 * first name it gave ("Sara" for Sara Lindqvist), so it joins that person's row; null when none or several fit.
 */
export function fullName(who: string, people: string[]): string | null {
  const key = nameKey(who);
  const exact = people.find((p) => nameKey(p) === key);
  if (exact) return exact;
  if (key.includes(' ')) return null;
  const firsts = people.filter((p) => nameKey(p).split(' ')[0] === key);
  return firsts.length === 1 ? firsts[0] : null;
}

const wordSet = (s: string): Set<string> => new Set(nameKey(s).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2));

/** Most of their words in common: the same promise, worded again by a second run. */
function sameWords(a: string, b: string): boolean {
  const [x, y] = [wordSet(a), wordSet(b)];
  const shared = [...x].filter((w) => y.has(w)).length;
  const all = new Set([...x, ...y]).size;
  return all > 0 && shared / all >= SAME_WORDS;
}

const fromNote = (i: FeedItem, noteId: string): boolean => noteOf(i) === noteId;

/**
 * Feed items for the promises found in `note`: what the person promised someone is an ask from them (Waiting on
 * you), what someone promised the person is owed by them (Waiting on others). A promise found again, though worded
 * otherwise (a second summary of the meeting), keeps its stored id: one marked done stays done.
 * ponytail: words in common, not meaning; a promise reworded beyond half its words comes back as new.
 */
export function promiseInputs(found: FoundPromise[], note: PromiseNote, stored: FeedItem[], now: string, makeId: () => string): FeedItemInput[] {
  const left = stored.filter((i) => fromNote(i, note.id));
  return found.map((p, rank): FeedItemInput => {
    const kind = p.direction === 'mine' ? 'ask' : 'owed';
    const who = fullName(p.who, note.people) ?? fullName(p.who, note.persons ?? []) ?? p.who.trim();
    const at = left.findIndex((i) => i.data.kind === kind && nameKey(i.who ?? '') === nameKey(who) && sameWords(i.title, p.what));
    const [prev] = at >= 0 ? left.splice(at, 1) : [];
    const occurredAt = prev?.occurredAt ?? now;
    return {
      externalId: prev?.externalId ?? `${note.id}:${makeId()}`,
      title: p.what,
      who,
      where: note.title,
      url: null,
      // Waiting on you lifts a promise due today or before (lib/home/waiting); a found promise is never urgent.
      urgency: 'later',
      rank,
      occurredAt,
      lastActivityAt: occurredAt,
      due: p.due,
      data: { kind, whoOrg: null, related: [], askedAt: occurredAt, excerpt: p.quote, projectId: null, projectName: null, noteId: note.id },
    };
  });
}

const asInput = (i: FeedItem): FeedItemInput => ({
  externalId: i.externalId, title: i.title, who: i.who, where: i.where, url: i.url, urgency: i.urgency, rank: i.rank,
  occurredAt: i.occurredAt, lastActivityAt: i.lastActivityAt, due: i.due, data: i.data,
});

/**
 * The whole local source after `note` was read again: the other notes' open promises as they are, and this
 * note's new ones. Its open promises not found again go; closed ones are kept a while, so they stay closed.
 */
export function localSnapshot(stored: FeedItem[], noteId: string, incoming: FeedItemInput[]): FeedItemInput[] {
  const others = stored.filter((i) => i.source === LOCAL_SOURCE && i.status === 'open' && !fromNote(i, noteId));
  return [...others.map(asInput), ...incoming];
}
