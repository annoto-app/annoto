import type { AnnotoObject, ObjectType, PropertyDef, ProseMirrorJSON } from '../../types/domain';
import type { WorkspaceStore } from '../../stores/useWorkspaceStore';
import { newId } from '../db/ids';
import { instantiateTemplate, pickTemplate, templateVars, type TemplateVars } from '../editor/template';
import type { Occurrence } from './types';
import { EMPTY_MEMORY, matchAttendees, type AttendeeMemory } from './meetingPeople';

/** Which Meeting note belongs to which occurrence: kept out of the notes (spec 2026-10-19 §4.5). */
export interface NoteLinks {
  /** Occurrence identity → note id, read fresh each time. */
  get(): Record<string, string>;
  link(eventKey: string, objectId: string): Promise<void>;
}

/** The property an earlier build put on the Meeting type; adopted, then removed. */
const LEGACY_EVENT_PROP = 'Calendar event';
/** Past this many, "With …" names the first ones and counts the rest. */
const NAMED = 5;

const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
const named = (name: string) => (t: ObjectType) => norm(t.name) === name;
const newestFirst = (a: AnnotoObject, b: AnnotoObject) => b.updatedAt.localeCompare(a.updatedAt);
const dateDef = (t: ObjectType) => t.properties.find((p) => p.kind === 'date');

/** The person's Meeting type: the type named "Meeting", any case. */
export function findMeetingType(types: ObjectType[]): ObjectType | null {
  return types.find(named('meeting')) ?? null;
}

/** The person's Person type: the type named "Person", any case. */
export function findPersonType(types: ObjectType[]): ObjectType | null {
  return types.find(named('person')) ?? null;
}

/** Where attendees go: the relation named People, else the first one that accepts a Person — never one limited to another type. */
export function peopleDefOf(t: ObjectType, types: ObjectType[]): PropertyDef | undefined {
  const personTypeId = findPersonType(types)?.id ?? null;
  const relations = t.properties.filter((p) => p.kind === 'object' && (!p.targetTypeId || p.targetTypeId === personTypeId));
  return relations.find((p) => norm(p.name) === 'people') ?? relations[0];
}

/** The person's own addresses: one per calendar they added, so they are never proposed to themselves. */
export const selfAddresses = (calendars: { address: string | null }[]): Set<string> =>
  new Set(calendars.flatMap((c) => (c.address ? [c.address.trim().toLowerCase()] : [])));

/**
 * The Meeting note of an occurrence: the one linked to it (so it survives the meeting moving),
 * else one written by hand that day with the same title and linked to no other meeting.
 */
export function noteForOccurrence(occ: Occurrence, day: string, objects: AnnotoObject[], types: ObjectType[], links: Record<string, string>): string | null {
  const type = findMeetingType(types);
  if (!type) return null;
  const notes = objects.filter((o) => o.typeId === type.id);
  const linked = links[occ.key];
  if (linked && notes.some((o) => o.id === linked)) return linked;
  const date = dateDef(type);
  if (!date) return null;
  const taken = new Set(Object.values(links));
  const byHand = notes
    .filter((o) => !taken.has(o.id) && o.properties?.[date.id] === day && norm(o.title) === norm(occ.title))
    .sort(newestFirst)[0];
  return byHand?.id ?? null;
}

/** The meeting a Meeting note belongs to, among the cached occurrences of its Date; null for a note with no meeting. */
export function meetingOfNote(noteId: string, objects: AnnotoObject[], types: ObjectType[], links: Record<string, string>, days: Record<string, Occurrence[]>): { occ: Occurrence; day: string } | null {
  const type = findMeetingType(types);
  const note = objects.find((o) => o.id === noteId);
  const date = type && dateDef(type);
  if (!type || !date || note?.typeId !== type.id) return null;
  const day = note.properties?.[date.id];
  if (typeof day !== 'string') return null;
  const occ = (days[day] ?? []).find((o) => noteForOccurrence(o, day, objects, types, links) === noteId);
  return occ ? { occ, day } : null;
}

/** Every note that belongs to one of these occurrences: the day lists it with its meeting, not again. */
export function attachedNotes(occs: Occurrence[], day: string, objects: AnnotoObject[], types: ObjectType[], links: Record<string, string>): Set<string> {
  return new Set(occs.map((o) => noteForOccurrence(o, day, objects, types, links)).filter((id): id is string => id !== null));
}

/** The Meeting type, created on first use with a date and a people relation. */
export async function ensureMeetingType(ws: WorkspaceStore): Promise<ObjectType> {
  if (!findMeetingType(ws.getState().objectTypes)) {
    const id = await ws.getState().createType({ name: 'Meeting', icon: 'calendar', color: 'teal' });
    await ws.getState().updateType(id, { properties: [{ id: newId(), name: 'Date', kind: 'date' }, { id: newId(), name: 'People', kind: 'object' }] });
  }
  const type = findMeetingType(ws.getState().objectTypes);
  if (!type) throw new Error("Couldn't create the Meeting type");
  return type;
}

const pad = (n: number) => String(n).padStart(2, '0');
const hhmm = (iso: string) => {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const text = (t: string): ProseMirrorJSON => ({ type: 'text', text: t });
const paragraph = (...content: ProseMirrorJSON[]): ProseMirrorJSON => (content.length ? { type: 'paragraph', content } : { type: 'paragraph' });
const heading = (t: string): ProseMirrorJSON => ({ type: 'heading', attrs: { level: 3 }, content: [text(t)] });

/** The call's service, for "Join Google Meet ↗". */
function service(url: string): string {
  const host = new URL(url).hostname;
  if (host === 'meet.google.com') return 'Google Meet';
  if (host === 'zoom.us' || host.endsWith('.zoom.us')) return 'Zoom';
  if (host.startsWith('teams.')) return 'Teams';
  if (host.endsWith('webex.com')) return 'Webex';
  if (host.endsWith('whereby.com')) return 'Whereby';
  return host === 'app.gather.town' ? 'Gather' : 'the call';
}

/** "Tom and Sam Rivera" · "Ada Byron, Michael, Nina, Frank, Stella and 19 more". */
function names(attendees: string[]): string {
  if (attendees.length > NAMED) return `${attendees.slice(0, NAMED).join(', ')} and ${attendees.length - NAMED} more`;
  return attendees.length === 1 ? attendees[0] : `${attendees.slice(0, -1).join(', ')} and ${attendees[attendees.length - 1]}`;
}

/**
 * A new Meeting note's body (layout B): when and the call link, who by name, then the type's
 * template — or, without one, the invite's description as Agenda, Notes and Action items.
 */
export function meetingNoteDoc(occ: Occurrence, template: ProseMirrorJSON | null, vars?: TemplateVars): ProseMirrorJSON {
  const when = occ.allDay ? text('All day') : text(`${hhmm(occ.start)}–${hhmm(occ.end)}`);
  const join = occ.videoUrl ? [text(' · '), { type: 'text', text: `Join ${service(occ.videoUrl)} ↗`, marks: [{ type: 'link', attrs: { href: occ.videoUrl } }] }] : [];
  const head = [paragraph(when, ...join), ...(occ.attendees.length ? [paragraph(text(`With ${names(occ.attendees.map((a) => a.name))}`))] : [])];
  if (template) return { type: 'doc', content: [...head, ...(instantiateTemplate(template, vars).content ?? [])] };
  const agenda = occ.description
    ? [heading('Agenda'), ...occ.description.split(/\n+/).map((line) => line.trim()).filter(Boolean).map((line) => paragraph(text(line)))]
    : [];
  return {
    type: 'doc',
    content: [
      ...head,
      ...agenda,
      heading('Notes'),
      { type: 'bulletList', content: [{ type: 'listItem', content: [paragraph()] }] },
      heading('Action items'),
      { type: 'taskList', content: [{ type: 'taskItem', attrs: { id: newId(), state: 'open', checked: false }, content: [paragraph()] }] },
    ],
  };
}

/**
 * "Notes" on a meeting (spec §4.5): its note when there is one, else a new Meeting note with the
 * title, the day, the people who have a Person note, and the body above. The link to the
 * meeting is kept out of the note. Existing notes are never changed.
 */
export async function openOrCreateMeetingNote(
  ws: WorkspaceStore,
  notes: NoteLinks,
  occ: Occurrence,
  day: string,
  known: { memory: AttendeeMemory; self: Set<string> } = { memory: EMPTY_MEMORY, self: new Set() },
): Promise<string> {
  const existing = noteForOccurrence(occ, day, ws.getState().objects, ws.getState().objectTypes, notes.get());
  if (existing) return existing;

  const type = await ensureMeetingType(ws);
  const personType = findPersonType(ws.getState().objectTypes);
  const persons = personType ? ws.getState().objects.filter((o) => o.typeId === personType.id) : [];
  const people = peopleDefOf(type, ws.getState().objectTypes);
  // Only the sure ones are written; doubts and new people wait in the field (meeting people §4.5).
  const attendees = occ.attendees.filter((a) => !a.email || !known.self.has(a.email));
  const sure = matchAttendees(attendees, persons, known.memory).flatMap((m) => (m.kind === 'sure' ? [m.personId] : []));

  const id = await ws.getState().createObjectTitled(occ.title, type.id);
  await notes.link(occ.key, id);
  const date = dateDef(type);
  if (date) await ws.getState().setPropertyValue(id, date.id, day);
  if (people && sure.length) await ws.getState().setPropertyValue(id, people.id, [...new Set(sure)]);
  await ws.getState().saveDoc(id, meetingNoteDoc(occ, pickTemplate(type.templates, null)?.doc ?? null, templateVars(occ.title, day)));
  return id;
}

/**
 * An earlier build kept the link in a visible "Calendar event" property on the Meeting type:
 * move its values into the hidden links, clear them, and drop the property. Idempotent.
 */
export async function adoptCalendarEventProperty(ws: WorkspaceStore, link: NoteLinks['link']): Promise<void> {
  const type = findMeetingType(ws.getState().objectTypes);
  const legacy = type?.properties.find((p) => p.name === LEGACY_EVENT_PROP && p.kind === 'text');
  if (!type || !legacy) return;
  for (const o of ws.getState().objects.filter((x) => x.typeId === type.id)) {
    const key = o.properties?.[legacy.id];
    if (typeof key !== 'string' || !key) continue;
    await link(key, o.id);
    await ws.getState().setPropertyValue(o.id, legacy.id, null);
  }
  await ws.getState().updateType(type.id, { properties: type.properties.filter((p) => p.id !== legacy.id) });
}
