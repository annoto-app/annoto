import type { ObjectTemplate, ObjectType, ProseMirrorJSON, TemplateSet } from '../../types/domain';
import { emptyDoc } from './content';
import { newId } from '../db/ids';
import { docPlainText } from './doc';
import { isoDayOf } from '../date/day';
import type { HeadingIcon } from './HeadingIcon';

const heading = (text: string, icon: HeadingIcon): ProseMirrorJSON => ({ type: 'heading', attrs: { level: 2, icon }, content: [{ type: 'text', text }] });
const para = (text?: string): ProseMirrorJSON => (text ? { type: 'paragraph', content: [{ type: 'text', text }] } : { type: 'paragraph' });
const caption = (text: string): ProseMirrorJSON => ({ type: 'paragraph', attrs: { variant: 'caption' }, content: [{ type: 'text', text }] });
const todo = (): ProseMirrorJSON => ({ type: 'taskItem', attrs: { checked: false, state: 'open' }, content: [para()] });
const todos = (n: number): ProseMirrorJSON => ({ type: 'taskList', content: Array.from({ length: n }, todo) });

/** Icon + caption of each seeded section — also used to upgrade saved templates. */
export const SECTION_ICONS: Record<string, HeadingIcon> = {
  'Focus': 'target', 'This week': 'target', 'Notes': 'pen', 'End of day': 'moon', 'Last week': 'history',
};
export const SECTION_CAPTIONS: Record<string, string> = {
  'Focus': 'The three things that make today a win.',
  'Notes': 'Anything goes — links, captures, half-thoughts.',
  'End of day': 'Two lines before you close the laptop.',
  'Last week': 'What moved, and what got stuck.',
  'This week': 'Three outcomes that make the week a win.',
};

/** Seeded Daily Note templates: Workday by default, Weekly review on Mondays. */
export const DAILY_TEMPLATES: TemplateSet = {
  defaultId: 'workday',
  templates: [
    {
      id: 'workday', name: 'Workday', weekday: null,
      doc: { type: 'doc', content: [heading('Focus', 'target'), caption(SECTION_CAPTIONS['Focus']), todos(3),
        heading('Notes', 'pen'), caption(SECTION_CAPTIONS['Notes']), para(),
        heading('End of day', 'moon'), caption(SECTION_CAPTIONS['End of day']), para('Win: '), para('Tomorrow: ')] },
    },
    {
      id: 'weekly-review', name: 'Weekly review', weekday: 1,
      doc: { type: 'doc', content: [heading('Last week', 'history'), caption(SECTION_CAPTIONS['Last week']), para('Wins: '), para('Stuck: '),
        heading('This week', 'target'), caption(SECTION_CAPTIONS['This week']), todos(3),
        heading('Notes', 'pen'), caption(SECTION_CAPTIONS['Notes']), para()] },
    },
  ],
};

/** Parse the stored column: a TemplateSet, or a bare doc from the single-template
 *  format (read as one default template). NULL / '' / junk → no templates. */
export function parseTemplateSet(raw: string | null | undefined): TemplateSet | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as TemplateSet | ProseMirrorJSON;
    if ((v as ProseMirrorJSON).type === 'doc') {
      return { defaultId: 'default', templates: [{ id: 'default', name: 'Default', weekday: null, doc: v as ProseMirrorJSON }] };
    }
    const set = v as TemplateSet;
    return Array.isArray(set.templates) && set.templates.length > 0 ? set : null;
  } catch {
    return null;
  }
}

/** Day of week of an ISO date, 0 = Sunday … 6 = Saturday. */
export function weekdayOf(iso: string): number {
  return new Date(`${iso}T00:00:00Z`).getUTCDay();
}

/** The template a new doc starts from: for a dated (daily) doc its weekday's
 *  template wins, else the set's default. */
export function pickTemplate(set: TemplateSet | null | undefined, dateIso: string | null): ObjectTemplate | null {
  if (!set) return null;
  if (dateIso) {
    const day = weekdayOf(dateIso);
    const byDay = set.templates.find((t) => t.weekday === day);
    if (byDay) return byDay;
  }
  return set.templates.find((t) => t.id === set.defaultId) ?? null;
}

/** What a template's {{date}}, {{time}} and {{title}} become. */
export interface TemplateVars { date: string; time: string; title: string }

const VAR = /\{\{\s*(date|time|title)\s*\}\}/g;

/** The variables for a new object called `title`: today (or `date`, a daily note's day) and the time now. */
export function templateVars(title: string, date?: string, now: Date = new Date()): TemplateVars {
  const time = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  return { date: date ?? isoDayOf(now), time, title };
}

/** `text` with its known variables filled; any other {{…}} stays as typed. */
export function fillVars(text: string, vars: TemplateVars): string {
  return text.replace(VAR, (_, key: keyof TemplateVars) => vars[key]);
}

/** A copy of `doc` with a fresh id on every todo — ids are task identity,
 *  so two docs built from one template must never share them — and, given
 *  `vars`, its variables filled (a text node left empty is dropped: ProseMirror
 *  rejects empty text). */
export function instantiateTemplate(doc: ProseMirrorJSON, vars?: TemplateVars): ProseMirrorJSON {
  const map = (n: ProseMirrorJSON): ProseMirrorJSON => ({
    ...n,
    ...(n.type === 'taskItem' ? { attrs: { ...n.attrs, id: newId() } } : {}),
    ...(vars && n.type === 'text' && n.text ? { text: fillVars(n.text, vars) } : {}),
    ...(n.content ? { content: n.content.map(map).filter((c) => c.type !== 'text' || c.text) } : {}),
  });
  return map(doc);
}

// Separators a title pattern can leave dangling once {{title}} is empty ("{{date}} – {{title}}").
const EDGE_SEPARATORS = /^[\s\-–—:|·,]+|[\s\-–—:|·,]+$/g;

/**
 * A new object's title from its template's title pattern and what the person typed:
 * no pattern → the typed title; a pattern with {{title}} → filled with it; a pattern
 * without {{title}} → used only when nothing was typed (a typed title wins).
 */
export function templateTitle(pattern: string | undefined, typed: string, vars: TemplateVars): string {
  const title = typed.trim();
  if (!pattern?.trim()) return title;
  if (title && !/\{\{\s*title\s*\}\}/.test(pattern)) return title;
  return fillVars(pattern, { ...vars, title }).replace(/\s+/g, ' ').replace(EDGE_SEPARATORS, '');
}

/** The template a create asked for: undefined → the set's default, null → blank, an id → that one. */
export function chooseTemplate(set: TemplateSet | null | undefined, templateId: string | null | undefined): ObjectTemplate | null {
  if (templateId === null || !set) return null;
  const id = templateId === undefined ? set.defaultId : templateId;
  return set.templates.find((t) => t.id === id) ?? null;
}

/** A row of the template picker: a template, or Blank (id null). */
export interface TemplateOption { id: string | null; name: string; isDefault: boolean }

/** The picker's rows: the default first, the other templates, then Blank. */
export function templateOptions(set: TemplateSet | null | undefined): TemplateOption[] {
  const templates = set?.templates ?? [];
  const ordered = [...templates.filter((t) => t.id === set?.defaultId), ...templates.filter((t) => t.id !== set?.defaultId)];
  return [...ordered.map((t) => ({ id: t.id, name: t.name, isDefault: t.id === set?.defaultId })), { id: null, name: 'Blank', isDefault: false }];
}

/** Whether creating an object of this type should ask which template: not when the
 *  only template is the default (it just applies) or there are none. */
export function needsTemplateChoice(set: TemplateSet | null | undefined): boolean {
  const n = set?.templates.length ?? 0;
  return n > 1 || (n === 1 && set?.defaultId !== set?.templates[0].id);
}

/** "Save as template": an object's body, properties and tags as a new template; its todos start open again. */
export function templateFromObject(
  name: string, doc: ProseMirrorJSON, properties: Record<string, unknown> | null, tagIds: string[],
): ObjectTemplate {
  const reopen = (n: ProseMirrorJSON): ProseMirrorJSON => ({
    ...n,
    ...(n.type === 'taskItem' ? { attrs: { ...n.attrs, checked: false, state: 'open' } } : {}),
    ...(n.content ? { content: n.content.map(reopen) } : {}),
  });
  return {
    id: newId(), name: name.trim() || 'Untitled template', weekday: null, doc: reopen(doc),
    ...(properties && Object.keys(properties).length ? { properties } : {}),
    ...(tagIds.length ? { tagIds } : {}),
  };
}

/** `set` with `template` added; a type's first template becomes its default. */
export function addTemplate(set: TemplateSet | null | undefined, template: ObjectTemplate): TemplateSet {
  if (!set) return { templates: [template], defaultId: template.id };
  return { ...set, templates: [...set.templates, template], defaultId: set.defaultId ?? template.id };
}

/**
 * A template fills a doc only the first time it is read — never once anything
 * was saved, so a note the user cleared stays clear. Daily notes also skip past
 * days: every browsed day auto-creates its note, and scrolling back through the
 * calendar must not fill history with empty scaffolds.
 */
export function shouldApplyTemplate(o: { hasDoc: boolean; isDaily: boolean; title: string; today: string }): boolean {
  if (o.hasDoc) return false;
  return !o.isDaily || o.title >= o.today; // ISO dates compare lexically
}

/** A template's plain text as a pattern: each variable matches whatever it was filled with. */
function templatePattern(doc: ProseMirrorJSON): RegExp {
  const escaped = docPlainText(doc).split(VAR).map((part, i) => (i % 2 ? '[^\\n]*' : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  return new RegExp(`^${escaped.join('')}$`);
}

/**
 * A doc with nothing the user wrote: no text at all, or exactly the text of one
 * of the type's templates (an untouched scaffold — todo ids/checks aside, its
 * variables filled with anything). Links and embeds count as text, so a note
 * that references anything is never blank.
 */
export function isBlankDoc(doc: ProseMirrorJSON, set: TemplateSet | null | undefined): boolean {
  const text = docPlainText(doc);
  if (text === '') return true;
  return (set?.templates ?? []).some((t) => templatePattern(t.doc).test(text));
}

/** What a new object starts with (see objectFromTemplate). `doc` null = none yet: getDoc fills the default on first open. */
export interface TemplatedObject {
  title: string;
  properties: Record<string, unknown> | null;
  doc: ProseMirrorJSON | null;
  tagIds: string[];
}

/**
 * A new object of `type` made from `templateId` (chooseTemplate: undefined = the default,
 * null = blank). Values for properties the type no longer has are dropped; text values
 * get their variables filled too.
 */
export function objectFromTemplate(
  type: ObjectType | undefined, templateId: string | null | undefined, typed: string, now: Date = new Date(),
): TemplatedObject {
  const template = chooseTemplate(type?.templates, templateId);
  // Blank on purpose: an empty doc, so the first open does not fill the default in.
  if (!template) return { title: typed.trim(), properties: null, doc: templateId === null ? emptyDoc() : null, tagIds: [] };
  const base = templateVars('', undefined, now);
  const title = templateTitle(template.title, typed, base);
  const vars = { ...base, title };
  const defIds = new Set(type?.properties.map((d) => d.id));
  const props = Object.entries(template.properties ?? {})
    .filter(([id]) => defIds.has(id))
    .map(([id, v]) => [id, typeof v === 'string' ? fillVars(v, vars) : v]);
  return {
    title,
    properties: props.length ? Object.fromEntries(props) : null,
    doc: instantiateTemplate(template.doc, vars),
    tagIds: template.tagIds ?? [],
  };
}
