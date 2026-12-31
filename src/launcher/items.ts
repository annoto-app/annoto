import { pagesFor, startsWords, type Place } from '../components/search/places';
import { isoDayOf } from '../lib/date/day';
import type { LauncherHit, LauncherStart } from '../lib/launcher/bridge';
import { eventAct, eventsAt, type LauncherEvent } from '../lib/launcher/events';
import { titleMatches } from '../lib/search/matchText';
import { isWebLink } from '../lib/webLink';

export type Command = 'screenshot' | 'clipboard' | 'record';

export type Item =
  | { kind: 'event'; event: LauncherEvent }
  | { kind: 'place'; place: Place }
  | { kind: 'object'; hit: LauncherHit }
  | { kind: 'command'; command: Command; label: string; short: string }
  | { kind: 'capture'; text: string }
  | { kind: 'link'; url: string };

export interface Section { label: string; items: Item[] }

const UP_NEXT = 3;
/** Asked for by name or by day, there is room for more. */
const EVENTS_FOUND = 5;
const OBJECTS_FOUND = 8;
/** Up to here a word may be the start of anything: it names no tool and no list of events. */
const MIN_COMMAND = 3;
const HAS_WORD = /[\p{L}\p{N}]/u;

const COMMANDS: { command: Command; label: string; short: string; words: string[] }[] = [
  { command: 'screenshot', label: 'Screenshot an area', short: 'Screenshot', words: ['screenshot', 'area'] },
  { command: 'clipboard', label: 'Image from clipboard', short: 'Clipboard', words: ['image', 'clipboard', 'paste'] },
  { command: 'record', label: 'Record an audio note', short: 'Audio note', words: ['record', 'audio', 'voice'] },
];
const toItem = ({ command, label, short }: (typeof COMMANDS)[number]): Item => ({ kind: 'command', command, label, short });

/** The tools under the list, always there. */
export const TOOLS: Item[] = COMMANDS.map(toItem);

const namesEvents = startsWords(['meetings', 'events', 'agenda', 'calendar', 'upcoming']);

/** One id per row, so the selection stays on it when others arrive above. */
export function itemKey(item: Item): string {
  switch (item.kind) {
    case 'event': return `event:${item.event.day}:${item.event.row.occ.key}`;
    case 'place': return `place:${item.place.id}`;
    case 'object': return `object:${item.hit.objectId}`;
    case 'command': return `command:${item.command}`;
    default: return item.kind;
  }
}

/** The verb shown on the selected row (↵ …). */
export function actionVerb(item: Item, now: Date): string {
  switch (item.kind) {
    case 'event': return { join: 'Join', notes: 'Notes', day: 'Open' }[eventAct(item.event, now)];
    case 'command': return 'Run';
    case 'capture': return 'Capture';
    case 'link': return 'Save';
    default: return 'Open';
  }
}

const toEvent = (event: LauncherEvent): Item => ({ kind: 'event', event });
const toPlace = (place: Place): Item => ({ kind: 'place', place });
const toObject = (hit: LauncherHit): Item => ({ kind: 'object', hit });
const filled = (sections: Section[]): Section[] => sections.filter((s) => s.items.length > 0);

/** Before anything is typed: what is next, today's note and what was open last. */
export function homeSections({ events, recent }: LauncherStart, now: Date): Section[] {
  return filled([
    { label: 'Up next', items: eventsAt(events, now).slice(0, UP_NEXT).map(toEvent) },
    { label: 'Go to', items: [...pagesFor('today', isoDayOf(now)).map(toPlace), ...recent.map(toObject)] },
  ]);
}

/** Saves what is typed: a web address as a link, anything else as a note. */
export const captureItem = (text: string): Item => (isWebLink(text) ? { kind: 'link', url: text } : { kind: 'capture', text });

/**
 * What a query finds. Enter runs the first row, so what is typed must name it: a page or a day, an object's title, an
 * event. A note that only mentions the words leads nowhere: then Enter captures, as it does when nothing is found.
 */
export function resultSections(query: string, hits: LauncherHit[], events: readonly LauncherEvent[], now: Date): Section[] {
  const q = query.trim();
  const named = (text: string) => HAS_WORD.test(q) && titleMatches(text, q);
  const longEnough = q.length >= MIN_COMMAND;
  const capture = captureItem(q);

  const pages = pagesFor(q, isoDayOf(now));
  const day = pages.flatMap(({ target }) => (target.kind === 'day' ? [target.date] : []))[0];
  const byName = longEnough && namesEvents(q);
  const found = eventsAt(events, now).filter((e) =>
    byName || (day ? e.day === day : named([e.row.occ.title, ...e.row.occ.attendees.map((a) => a.name)].join(' '))));
  // Enter on an event can start a recording: found by who will be there, or by a letter or two, it is only listed.
  const isTitled = (e: LauncherEvent) => longEnough && named(e.row.occ.title);
  const inOrder = byName || day ? found : [...found.filter(isTitled), ...found.filter((e) => !isTitled(e))];

  // The exact title, then the titles with these words, then the notes that only say them.
  const rank = ({ title }: LauncherHit) => (title.trim().toLowerCase() === q.toLowerCase() ? 0 : named(title) ? 1 : 2);
  const objects: Section = { label: 'Objects', items: [...hits].sort((a, b) => rank(a) - rank(b)).slice(0, OBJECTS_FOUND).map(toObject) };
  const agenda: Section = { label: 'Events', items: inOrder.slice(0, EVENTS_FOUND).map(toEvent) };
  const places: Section = { label: 'Go to', items: pages.map(toPlace) };
  const tools = capture.kind === 'link' || !longEnough ? [] : COMMANDS.filter((c) => startsWords(c.words)(q)).map(toItem);
  const actions: Section = { label: 'Actions', items: [...tools, capture] };

  const titled = hits.some((h) => named(h.title));
  const leads = capture.kind !== 'link' && (pages.length > 0 || titled || (byName ? found.length > 0 : found.some(isTitled)));
  const results = byName || day || !titled ? [places, agenda, objects] : [places, objects, agenda];
  return filled(leads ? [...results, actions] : [actions, ...results]);
}
