import type { ObjectTemplate, ProseMirrorJSON, TemplateSet } from '../../types/domain';
import { newId } from '../db/ids';
import { docPlainText } from './doc';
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

/** A copy of `doc` with a fresh id on every todo — ids are task identity,
 *  so two docs built from one template must never share them. */
export function instantiateTemplate(doc: ProseMirrorJSON): ProseMirrorJSON {
  const map = (n: ProseMirrorJSON): ProseMirrorJSON => ({
    ...n,
    ...(n.type === 'taskItem' ? { attrs: { ...n.attrs, id: newId() } } : {}),
    ...(n.content ? { content: n.content.map(map) } : {}),
  });
  return map(doc);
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

/**
 * A doc with nothing the user wrote: no text at all, or exactly the text of one
 * of the type's templates (an untouched scaffold — todo ids/checks aside). Links
 * and embeds count as text, so a note that references anything is never blank.
 */
export function isBlankDoc(doc: ProseMirrorJSON, set: TemplateSet | null | undefined): boolean {
  const text = docPlainText(doc);
  if (text === '') return true;
  return (set?.templates ?? []).some((t) => docPlainText(t.doc) === text);
}
