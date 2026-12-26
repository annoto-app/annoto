import type { SettingsSection, ViewTarget } from '../../lib/nav/target';
import type { CollectionDef } from '../../lib/collections/types';
import type { ObjectType, Tag } from '../../types/domain';
import { addDays, shortDate } from '../../lib/date/day';
import { parseNaturalDate } from '../../lib/tasks/dates';
import { SECTIONS, SYNC_SECTION, isDesktopOnly } from '../settings/sections';

/** Somewhere in the app ⌘K opens: a page, a day, a Settings section, a tag, a collection. */
export interface Place {
  id: string;
  label: string;
  target: ViewTarget;
  meta?: string;
  /** A collection's or a tag's own look; the palette picks the icon of the others from the target. */
  icon?: string | null;
  color?: string | null;
}

/** Whether each typed word starts one of `names`: how a typed command finds its action. */
export const startsWords = (names: string[]) => (q: string): boolean => {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  return words.length > 0 && words.every((w) => names.some((n) => n.startsWith(w)));
};

/** One letter opens nothing: what is typed starts a name from its second. */
const MIN_NAME = 2;
/** Days are named from their fourth letter: "sun" may be a note about the sun. */
const MIN_DAY = 4;
const MAX_LISTS = 5;
const MAX_SECTIONS = 3;
const DAY_NAMES = ['tomorrow', 'yesterday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

const PAGES: { id: string; label: string; target: ViewTarget; names: string[] }[] = [
  { id: 'home', label: 'Home', target: { kind: 'home' }, names: ['home'] },
  { id: 'calendar', label: 'Calendar', target: { kind: 'calendar' }, names: ['calendar'] },
  { id: 'inbox', label: 'Inbox', target: { kind: 'inbox' }, names: ['inbox'] },
  { id: 'tasks', label: 'Tasks', target: { kind: 'tasks' }, names: ['tasks', 'to-dos', 'todos'] },
  { id: 'trash', label: 'Trash', target: { kind: 'trash' }, names: ['trash', 'deleted'] },
  { id: 'settings', label: 'Settings', target: { kind: 'settings' }, names: ['settings', 'preferences'] },
];

function dayPlace(query: string, today: string): Place | null {
  const full = query.length >= MIN_DAY ? DAY_NAMES.find((d) => d.startsWith(query)) ?? query : query;
  if (full === 'yesterday') {
    const date = addDays(today, -1);
    return { id: `day:${date}`, label: 'Yesterday', meta: shortDate(date), target: { kind: 'day', date } };
  }
  const day = parseNaturalDate(full, today);
  // Today is its own page below.
  if (!day || day.date === today) return null;
  return { id: `day:${day.date}`, label: day.label, meta: shortDate(day.date), target: { kind: 'day', date: day.date } };
}

/** The pages and days whose name starts with what is typed. They lead the results: ↵ goes there. */
export function pagesFor(query: string, today: string): Place[] {
  const q = query.trim().toLowerCase();
  if (q.length < MIN_NAME) return [];
  const day = dayPlace(q, today);
  const daily: Place = { id: 'today', label: 'Daily note', meta: shortDate(today), target: { kind: 'day', date: today } };
  return [
    ...(day ? [day] : []),
    ...(['daily note', 'today'].some((n) => n.startsWith(q)) ? [daily] : []),
    ...PAGES.filter((p) => p.names.some((n) => n.startsWith(q))).map(({ id, label, target }) => ({ id, label, target })),
  ];
}

/** The Settings sections named by, or holding, what is typed; after "settings", the sections it goes on to name. */
export function sectionsFor(query: string, { web, syncs }: { web: boolean; syncs: boolean }): Place[] {
  const q = query.trim().toLowerCase();
  const rest = q.replace(/^settings?\s+/, '');
  if (rest.length < MIN_NAME) return [];
  const place = (id: SettingsSection, label: string): Place => ({ id: `settings:${id}`, label: `Settings › ${label}`, target: { kind: 'settings', section: id } });
  const sections = [...SECTIONS, ...(syncs ? [SYNC_SECTION] : [])].filter((s) => !(web && isDesktopOnly(s.id)));
  const named = sections.filter((s) => startsWords(s.label.toLowerCase().split(' '))(rest));
  const holding = sections.filter((s) => !named.includes(s) && startsWords(s.words)(rest));
  return [...named, ...holding].slice(0, MAX_SECTIONS).map((s) => place(s.id, s.label));
}

/** The person's own lists, tags and collections: every typed word starts a word of the name; "#" asks for tags alone. */
export function listsFor(query: string, tags: readonly Tag[], collections: readonly CollectionDef[]): Place[] {
  const onlyTags = query.trim().startsWith('#');
  const q = query.trim().replace(/^#/, '');
  if (!onlyTags && q.length < MIN_NAME) return [];
  const named = (name: string) => q === '' || startsWords(name.toLowerCase().split(/[\s/_-]+/).concat(name.toLowerCase()))(q);
  const own = onlyTags ? [] : collections.filter((c) => c.id !== 'inbox' && c.id !== 'tasks' && named(c.name));
  return [
    ...own.map((c): Place => ({ id: `collection:${c.id}`, label: c.name, meta: 'Collection', icon: c.icon, color: c.color, target: { kind: 'collection', collectionId: c.id } })),
    ...tags.filter((t) => named(t.name)).map((t): Place => ({ id: `tag:${t.id}`, label: `#${t.name}`, meta: 'Tag', color: t.color, target: { kind: 'tag', tagId: t.id } })),
  ].slice(0, MAX_LISTS);
}

/** "new book Dune" → a Book titled Dune; "new bo" → a Book to title. The longest type name wins. */
export function newOfType(query: string, types: readonly ObjectType[]): { type: ObjectType; title: string } | null {
  const asked = /^new\s+(\S.*)$/i.exec(query.trim())?.[1];
  if (!asked) return null;
  const low = asked.toLowerCase();
  const byLength = [...types].sort((a, b) => b.name.length - a.name.length);
  const whole = byLength.find((t) => low === t.name.toLowerCase() || low.startsWith(`${t.name.toLowerCase()} `));
  if (whole) return { type: whole, title: asked.slice(whole.name.length).trim() };
  const started = byLength.find((t) => t.name.toLowerCase().startsWith(low));
  return started ? { type: started, title: '' } : null;
}
