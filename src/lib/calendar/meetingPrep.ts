import type { AnnotoObject, ObjectType, ProseMirrorJSON } from '../../types/domain';
import type { TaskItem } from '../tasks/types';
import { isoDayOf } from '../date/day';
import { lastRecording } from '../editor/MeetingRecordingNode';
import { findMeetingType, findPersonType, peopleDefOf } from './meetingNotes';
import { matchAttendees, nameKey, type AttendeeMemory } from './meetingPeople';
import type { Attendee } from './types';

/**
 * Meeting prep: what you have with a meeting's people from before — the last meetings and notes
 * with them, the open to-dos that name them or came out of those meetings, and what the last one
 * decided. No model and no scan of every note: objects and to-dos are already in memory, the notes
 * that link a person come from the links table's target index, and at most MAX_MEETINGS docs are read.
 */

const MAX_MEETINGS = 3;
const MAX_NOTES = 3;
const MAX_TODOS = 5;
const MAX_DECISIONS = 3;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface PrepLink { id: string; title: string; date: string | null }
/** The latest earlier meeting that has a summary or a chosen decision. */
export interface LastTime { noteId: string; title: string; date: string; summary: string | null; decisions: string[] }

export interface MeetingPrep {
  /** Earlier Meeting notes with any of the people, newest first. */
  meetings: PrepLink[];
  /** Other notes that link to one of them, last changed first. */
  notes: PrepLink[];
  /** Open to-dos, due first. */
  todos: TaskItem[];
  lastTime: LastTime | null;
}

export interface PrepRequest {
  /** Who the meeting is with: Person notes (prepPeople). */
  personIds: string[];
  /** The meeting's day: Meeting notes dated before it are the earlier ones. */
  day: string;
  /** The meeting's own note, left out of everything. */
  noteId: string | null;
}

/** What prep reads: the workspace store's state fits. */
export interface PrepReads {
  objects: AnnotoObject[];
  objectTypes: ObjectType[];
  tasks: TaskItem[];
  linkSources(targetIds: string[]): Promise<string[]>;
  storedDocs(objectIds: string[]): Promise<{ objectId: string; doc: ProseMirrorJSON }[]>;
}

export const EMPTY_PREP: MeetingPrep = { meetings: [], notes: [], todos: [], lastTime: null };

export const isEmptyPrep = (p: MeetingPrep): boolean => !p.meetings.length && !p.notes.length && !p.todos.length;

const idsIn = (value: unknown): string[] => (Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string') : []);

/**
 * Who a meeting is with: the objects its note's People field links, and the attendees Annoto is
 * sure of (meeting people §4.2) — never the person themselves (`self`).
 */
export function prepPeople(attendees: Attendee[], noteId: string | null, objects: AnnotoObject[], types: ObjectType[], memory: AttendeeMemory, self: Set<string>): string[] {
  const personType = findPersonType(types);
  const persons = personType ? objects.filter((o) => o.typeId === personType.id) : [];
  const others = attendees.filter((a) => !a.email || !self.has(a.email));
  const sure = matchAttendees(others, persons, memory).flatMap((m) => (m.kind === 'sure' ? [m.personId] : []));
  const meetingType = findMeetingType(types);
  const def = meetingType ? peopleDefOf(meetingType, types) : undefined;
  const note = noteId ? objects.find((o) => o.id === noteId) : undefined;
  const exists = new Set(objects.map((o) => o.id));
  const linked = def ? idsIn(note?.properties?.[def.id]).filter((id) => exists.has(id)) : [];
  return [...new Set([...linked, ...sure])];
}

/** " ada lovelace " — letters and digits only, accents dropped, padded so a phrase matches whole words. */
export const words = (s: string): string => ` ${nameKey(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;

/**
 * The phrases that name these people in a to-do: each full title, and a first name too when no
 * other Person note starts with it ("Send Ada the draft").
 * ponytail: first names by exact word only; nicknames and inflections are missed.
 */
function namePhrases(people: AnnotoObject[], persons: AnnotoObject[]): string[] {
  const firsts = new Map<string, number>();
  for (const p of persons) {
    const first = words(p.title).trim().split(' ')[0];
    if (first) firsts.set(first, (firsts.get(first) ?? 0) + 1);
  }
  return people.flatMap((p) => {
    const full = words(p.title).trim();
    if (!full) return [];
    const first = full.split(' ')[0];
    return full.includes(' ') && firsts.get(first) === 1 ? [full, first] : [full];
  });
}

/** Chosen decisions in a doc, as "Name: option". */
function decisionsIn(doc: ProseMirrorJSON): string[] {
  const out: string[] = [];
  const walk = (n: ProseMirrorJSON) => {
    if (n.type === 'decision') {
      const options = Array.isArray(n.attrs?.options) ? (n.attrs.options as { id?: string; title?: string }[]) : [];
      const chosen = options.find((o) => o?.id !== undefined && o.id === n.attrs?.chosen)?.title;
      const name = typeof n.attrs?.name === 'string' ? n.attrs.name.trim() : '';
      if (chosen) out.push(name ? `${name}: ${chosen}` : chosen);
    }
    n.content?.forEach(walk);
  };
  walk(doc);
  return out.slice(0, MAX_DECISIONS);
}

/** The prep for one meeting; EMPTY_PREP when it is with no one Annoto knows. */
export async function meetingPrep(reads: PrepReads, req: PrepRequest): Promise<MeetingPrep> {
  const people = new Set(req.personIds);
  if (!people.size) return EMPTY_PREP;
  const { objects, objectTypes: types, tasks } = reads;
  const meetingType = findMeetingType(types);
  const peopleDef = meetingType ? peopleDefOf(meetingType, types) : undefined;
  const dateDef = meetingType?.properties.find((p) => p.kind === 'date');
  const dayOf = (o: AnnotoObject): string => {
    const v = dateDef ? o.properties?.[dateDef.id] : null;
    return typeof v === 'string' && DAY_RE.test(v) ? v : isoDayOf(new Date(o.createdAt));
  };

  const isMeeting = (o: AnnotoObject) => !!meetingType && o.typeId === meetingType.id;
  const earlier = objects
    .filter((o) => isMeeting(o) && o.id !== req.noteId && dayOf(o) < req.day && !!peopleDef && idsIn(o.properties?.[peopleDef.id]).some((id) => people.has(id)))
    .map((o) => ({ o, day: dayOf(o) }))
    .sort((a, b) => b.day.localeCompare(a.day) || b.o.updatedAt.localeCompare(a.o.updatedAt))
    .slice(0, MAX_MEETINGS);
  const meetings = earlier.map(({ o, day }) => ({ id: o.id, title: o.title, date: day }));
  const listed = new Set([...meetings.map((m) => m.id), ...people, ...(req.noteId ? [req.noteId] : [])]);

  const byId = new Map(objects.map((o) => [o.id, o]));
  // Read only: a note never opened has no doc yet, and prep must not make one.
  const [sources, stored] = await Promise.all([reads.linkSources([...people]), reads.storedDocs(meetings.map((m) => m.id))]);
  const docOf = new Map(stored.map((d) => [d.objectId, d.doc]));
  const notes = sources
    .map((id) => byId.get(id))
    // A later meeting that links them is not "from before".
    .filter((o): o is AnnotoObject => !!o && !listed.has(o.id) && !(isMeeting(o) && dayOf(o) >= req.day))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, MAX_NOTES)
    .map((o) => ({ id: o.id, title: o.title, date: null }));

  const personType = findPersonType(types);
  const persons = personType ? objects.filter((o) => o.typeId === personType.id) : [];
  const phrases = namePhrases([...people].flatMap((id) => byId.get(id) ?? []), persons);
  const fromThem = new Set([...meetings.map((m) => m.id), ...people]);
  const todos = tasks
    .filter((t) => {
      if (t.state === 'done' || t.objectId === req.noteId) return false;
      const said = words(t.text);
      return fromThem.has(t.objectId) || phrases.some((p) => said.includes(` ${p} `));
    })
    .sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999'))
    .slice(0, MAX_TODOS);

  let lastTime: LastTime | null = null;
  for (const m of meetings) {
    const doc = docOf.get(m.id);
    if (!doc) continue;
    const summary = lastRecording(doc)?.summary?.trim() || null;
    const decisions = decisionsIn(doc);
    if (summary || decisions.length) {
      lastTime = { noteId: m.id, title: m.title, date: m.date, summary, decisions };
      break;
    }
  }
  return { meetings, notes, todos, lastTime };
}
