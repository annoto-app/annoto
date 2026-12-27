import type { AnnotoObject, ObjectType } from '../../types/domain';
import { words } from '../calendar/meetingPrep';
import { FILED } from '../editor/doc';
import { objectTaskState, resolveTaskDef } from './statusLabel';
import type { TaskItem } from './types';

/*
 * What a to-do is about. Worked out from the notes and never stored: the note it is written in; for one in a Daily note,
 * the note it links to or names, or the heading over it does; else the one open project with a word of its title in it. Anything less
 * sure is a suggestion (suggestTopic, and search by meaning in components/tasks/useSuggestions).
 */

export interface TopicReads { objects: AnnotoObject[]; objectTypes: ObjectType[]; dailyTypeId: string | null; meetingTypeId: string | null; personTypeId: string | null }

/** A word → the one note that has it, or null when several do. */
type Owners = ReadonlyMap<string, string | null>;

export interface TopicIndex {
  dailyTypeId: string | null;
  /** Names, in padded words → what they name. */
  phrases: ReadonlyMap<string, string>;
  /** Words in the titles of open projects. */
  projectWords: Owners;
  /** Words in the titles of the other notes a to-do can be filed under. */
  noteWords: Owners;
  /** Open projects. */
  projects: ReadonlySet<string>;
  /** Every note a to-do can be filed under: not a day, a meeting or a person. */
  places: ReadonlySet<string>;
  /** Every note a link can say a to-do is about: all but the days. */
  notes: ReadonlySet<string>;
}

const MAX_NAME_WORDS = 7;
/** Shorter words ("plan", "home", "list") say little about what a to-do is about. */
const TELLING_LETTERS = 5;

const listOf = (text: string): string[] => words(text).trim().split(' ').filter(Boolean);
const telling = (list: string[]): string[] => list.filter((w) => w.length >= TELLING_LETTERS);

function ownersOf(objects: AnnotoObject[]): Owners {
  const owners = new Map<string, string | null>();
  for (const o of objects) for (const w of new Set(telling(listOf(o.title)))) owners.set(w, owners.has(w) ? null : o.id);
  return owners;
}

/** Each person by full name, and by first name when no one else starts with it ("Send Ada the draft"), as in meeting prep. */
function peopleNames(persons: AnnotoObject[]): [string, string][] {
  const named = persons.map((p) => ({ id: p.id, list: listOf(p.title) })).filter((p) => p.list.length > 0);
  const firsts = new Map<string, number>();
  for (const { list } of named) firsts.set(list[0], (firsts.get(list[0]) ?? 0) + 1);
  return named.flatMap(({ id, list }): [string, string][] => [...(firsts.get(list[0]) === 1 ? [[list[0], id] as [string, string]] : []), [list.join(' '), id]]);
}

export function topicIndex({ objects, objectTypes, dailyTypeId, meetingTypeId, personTypeId }: TopicReads): TopicIndex {
  const types = new Map(objectTypes.map((t) => [t.id, t]));
  const isProject = (o: AnnotoObject) => !!resolveTaskDef(types.get(o.typeId)?.properties ?? []);
  const persons = objects.filter((o) => o.typeId === personTypeId);
  const places = objects.filter((o) => !o.inbox && o.typeId !== dailyTypeId && o.typeId !== meetingTypeId && o.typeId !== personTypeId);
  const open = places.filter((o) => isProject(o) && objectTaskState(o.properties, types.get(o.typeId)!.properties) !== 'done');
  // A one-word title names a project only: a page called "Notes" would else claim every to-do that says the word.
  const named = objects.filter((o) => o.typeId !== dailyTypeId && o.typeId !== personTypeId && (isProject(o) || listOf(o.title).length > 1));
  const byRank = [...named].sort((a, b) => Number(isProject(a)) - Number(isProject(b)));
  return {
    dailyTypeId,
    phrases: new Map([
      ...peopleNames(persons),
      ...byRank.map((o): [string, string] => [listOf(o.title).join(' '), o.id]),
    ]),
    projectWords: ownersOf(open),
    noteWords: ownersOf(places.filter((o) => !isProject(o))),
    projects: new Set(open.map((o) => o.id)),
    places: new Set(places.map((o) => o.id)),
    notes: new Set(objects.filter((o) => o.typeId !== dailyTypeId).map((o) => o.id)),
  };
}

/** What a text names, the longest name first. */
export function namedIn(text: string, index: TopicIndex): string[] {
  const list = listOf(text);
  const found: string[] = [];
  for (let size = Math.min(MAX_NAME_WORDS, list.length); size > 0; size--) {
    for (let i = 0; i + size <= list.length; i++) {
      const id = index.phrases.get(list.slice(i, i + size).join(' '));
      if (id && !found.includes(id)) found.push(id);
    }
  }
  return found;
}

/** The note a line's links say it is about, a project before the rest. */
const linkedIn = (links: string[], index: TopicIndex): string | undefined => links.find((id) => index.projects.has(id)) ?? links.find((id) => index.notes.has(id));

/** The one note its words point to; the first word is left out, as it is the verb ("Order a lamp" is not "Order seeds"). */
function byWord(text: string, owners: Owners): string | null {
  for (const w of telling(listOf(text).slice(1))) {
    const id = owners.get(w);
    if (id) return id;
  }
  return null;
}

/** What a to-do is about, when that is sure; null when it is not. */
export function topicOf(task: TaskItem, index: TopicIndex): string | null {
  if (task.kind === 'object' || task.sourceTypeId !== index.dailyTypeId) return task.objectId;
  const { links = [], over } = task.context ?? {};
  return linkedIn(links, index) ?? namedIn(task.text, index)[0]
    ?? linkedIn(over?.links ?? [], index) ?? namedIn(over?.text ?? '', index)[0]
    ?? byWord(task.text, index.projectWords);
}

/** A guess for a to-do with no topic, from the titles of the other notes. */
export const suggestTopic = (task: TaskItem, index: TopicIndex): string | null => byWord(task.text, index.noteWords);

/** A to-do's text under its topic's name: without the link that filed it there, which says that name again. */
export const underTopic = (text: string, topic: string): string =>
  (text.endsWith(`${FILED}${topic}`) && text.length > FILED.length + topic.length ? text.slice(0, -(FILED.length + topic.length)) : text);

export interface TopicGroup { topicId: string; tasks: TaskItem[] }

/** To-dos by topic, projects first, then the topic with the most; `single` are the Task objects with no to-do beside
 *  them, which would each be a group of itself; `loose` are the to-dos with no topic. */
export function byTopic(tasks: TaskItem[], index: TopicIndex): { groups: TopicGroup[]; single: TaskItem[]; loose: TaskItem[] } {
  const groups = new Map<string, TaskItem[]>();
  const loose: TaskItem[] = [];
  for (const t of tasks) {
    const id = topicOf(t, index);
    const list = id === null ? loose : groups.get(id);
    if (list) list.push(t);
    else groups.set(id!, [t]);
  }
  const isSingle = (list: TaskItem[]) => list.length === 1 && list[0].kind === 'object';
  return {
    single: [...groups.values()].filter(isSingle).flat(),
    groups: [...groups].filter(([, list]) => !isSingle(list)).map(([topicId, list]) => ({ topicId, tasks: list }))
      .sort((a, b) => Number(index.projects.has(b.topicId)) - Number(index.projects.has(a.topicId)) || b.tasks.length - a.tasks.length),
    loose,
  };
}
