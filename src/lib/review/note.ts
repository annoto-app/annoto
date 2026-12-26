// The Weekly review kept as a note (docs/weekly-review.md#keep-it-as-a-note): an object of the "Weekly review" type, made
// on first use like the Meeting type, one per week (its Date is the week's Monday). Its body is the review as it stood,
// with [[links]] to the notes, meetings and people it names, so each of them shows the week among its backlinks.
import type { AnnotoObject, ObjectType, ProseMirrorJSON } from '../../types/domain';
import type { WorkspaceStore } from '../../stores/useWorkspaceStore';
import type { TaskItem } from '../tasks/types';
import { newId } from '../db/ids';
import { addDays, isoWeek, shortDate } from '../date/day';
import { wikilinkNodeJSON } from '../editor/wikilink';
import { weekOf, weekSentence, weekTitle, type TaskReview } from './week';

export const WEEK_TYPE_NAME = 'Weekly review';

const norm = (s: string): string => s.trim().replace(/\s+/g, ' ').toLowerCase();

/** The person's Weekly review type: the type named so, any case. */
export function findWeekType(types: ObjectType[]): ObjectType | null {
  return types.find((t) => norm(t.name) === norm(WEEK_TYPE_NAME)) ?? null;
}

/** The Monday that names the week starting `start`, itself a Monday or the Sunday before it. */
const mondayOf = (start: string): string => weekOf(start, 0);

const dateDefOf = (type: ObjectType) => type.properties.find((p) => p.kind === 'date');

/** The note kept for the week starting `start`, or null. */
export function weekNoteOf(objects: AnnotoObject[], types: ObjectType[], start: string): AnnotoObject | null {
  const type = findWeekType(types);
  const date = type && dateDefOf(type);
  if (!type || !date) return null;
  return objects.find((o) => o.typeId === type.id && o.properties?.[date.id] === mondayOf(start)) ?? null;
}

/** 'Week 49, 2026': the year is the ISO week's, so the week of Dec 28, 2026 is 'Week 53, 2026'. */
export function weekNoteTitle(start: string): string {
  const monday = mondayOf(start);
  return `Week ${isoWeek(monday)}, ${addDays(monday, 3).slice(0, 4)}`;
}

export interface NoteInput {
  start: string;
  tasks: TaskReview;
  meetings: { title: string; day: string; time: string | null; noteId: string | null; summary: string | null }[];
  people: { id: string; title: string; meetings: number }[];
  created: { id: string; title: string }[];
  edited: { id: string; title: string; days: number }[];
  /** The recap, when one was written. */
  recap: string | null;
}

type Node = ProseMirrorJSON;
const text = (t: string): Node => ({ type: 'text', text: t });
const link = (id: string, title: string): Node => wikilinkNodeJSON(id, title || 'Untitled');
const paragraph = (...content: Node[]): Node => (content.length ? { type: 'paragraph', content } : { type: 'paragraph' });
const heading = (level: 2 | 3, t: string): Node => ({ type: 'heading', attrs: { level }, content: [text(t)] });
const bullets = (items: Node[][]): Node => ({ type: 'bulletList', content: items.map((c) => ({ type: 'listItem', content: [paragraph(...c)] })) });
const weekday = (iso: string): string => shortDate(iso).split(',')[0];

/** A to-do as a line: its words, when it was due, how many times, and the note it is in. */
function todoLine(t: TaskItem, times = 1): Node[] {
  const extra = [t.state !== 'done' && t.date ? shortDate(t.date) : '', times > 1 ? `×${times}` : ''].filter(Boolean).join(', ');
  return [text(`${t.text}${extra ? ` (${extra})` : ''} · `), link(t.objectId, t.sourceTitle)];
}

/** A group: its heading, then its lines; nothing when empty. */
const group = (title: string, lines: Node[][], level: 2 | 3 = 3): Node[] => (lines.length ? [heading(level, `${title} (${lines.length})`), bullets(lines)] : []);

/** The note's body: the week's sentence and recap, the review's sections, then a place for the person's own words. */
export function weekNoteDoc(input: NoteInput): ProseMirrorJSON {
  const { start, tasks } = input;
  const sentence = weekSentence({ done: tasks.done.length, overdue: tasks.overdue.length, meetings: input.meetings.length, people: input.people.length, created: input.created.length });
  const todos = [
    ...group('Done', tasks.done.map((d) => todoLine(d.task, d.times))),
    ...group('Overdue', tasks.overdue.map((t) => todoLine(t))),
    ...group('Still open', tasks.open.map((t) => todoLine(t))),
  ];
  const meetings = input.meetings.map((m) => {
    const when = text(`${weekday(m.day)}${m.time ? ` ${m.time.slice(0, 5)}` : ''} · `);
    const title = m.noteId ? link(m.noteId, m.title) : text(m.title || 'Untitled');
    return [when, title, ...(m.summary ? [text(`: ${m.summary}`)] : [])];
  });
  const people = input.people.flatMap((p, i) => [...(i ? [text(', ')] : []), link(p.id, p.title), ...(p.meetings > 1 ? [text(` ×${p.meetings}`)] : [])]);
  const notes = [
    ...group('New', input.created.map((n) => [link(n.id, n.title)])),
    ...group('Most edited', input.edited.map((n) => [link(n.id, n.title), text(` · ${n.days} ${n.days === 1 ? 'day' : 'days'}`)])),
  ];
  return {
    type: 'doc',
    content: [
      paragraph(text(`${weekTitle(start).range} · ${sentence}`)),
      ...(input.recap ? [heading(2, 'Recap'), paragraph(text(input.recap))] : []),
      ...(todos.length ? [heading(2, 'To-dos'), ...todos] : []),
      ...group('Meetings', meetings, 2),
      ...(people.length ? [heading(2, 'People met'), paragraph(...people)] : []),
      ...(notes.length ? [heading(2, 'Notes'), ...notes] : []),
      heading(2, 'Thoughts'),
      paragraph(),
    ],
  };
}

/** The Weekly review type, made on first use with the Date that names its week. */
async function ensureWeekType(ws: WorkspaceStore): Promise<ObjectType> {
  if (!findWeekType(ws.getState().objectTypes)) {
    const id = await ws.getState().createType({ name: WEEK_TYPE_NAME, icon: 'list', color: 'green' });
    await ws.getState().updateType(id, { properties: [{ id: newId(), name: 'Date', kind: 'date' }] });
  }
  const type = findWeekType(ws.getState().objectTypes);
  if (!type) throw new Error("Couldn't create the Weekly review type");
  return type;
}

/**
 * The week's note: the one kept before, untouched (it is the person's now), else a new one holding the review as it
 * stands. Resolves to its id.
 */
export async function keepWeekAsNote(ws: WorkspaceStore, input: NoteInput): Promise<string> {
  const kept = weekNoteOf(ws.getState().objects, ws.getState().objectTypes, input.start);
  if (kept) return kept.id;
  const type = await ensureWeekType(ws);
  const date = dateDefOf(type);
  // A Weekly review type the person made by hand may have no date: add one, the week is named by it.
  const dateId = date?.id ?? newId();
  if (!date) await ws.getState().updateType(type.id, { properties: [...type.properties, { id: dateId, name: 'Date', kind: 'date' }] });
  const id = await ws.getState().createObject(type.id, weekNoteTitle(input.start), null);
  // The store reports a failure in its error line and resolves to no id.
  if (!id) throw new Error(ws.getState().error ?? "The note couldn't be made.");
  await ws.getState().setPropertyValue(id, dateId, mondayOf(input.start));
  await ws.getState().saveDoc(id, weekNoteDoc(input));
  return id;
}
