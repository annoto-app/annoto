import type { AnnotoObject, ProseMirrorJSON } from '../../types/domain';
import { newId } from '../db/ids';
import { formatDueLabel } from '../tasks/format';
import { pillAttrs } from '../editor/repeatTodo';
import type { RepeatRule } from '../tasks/repeat';
import { shortDate } from '../date/day';
import { wikilinkNodeJSON } from '../editor/wikilink';
import type { ProjectRef } from '../home/askProject';
import { isThread, type FeedItem } from './types';
import { sourceLabel } from './syncLabel';

/** A note a feed item can link to. */
export interface NoteLink { id: string; title: string }

/**
 * A one-item todo list for a feed item: the text links back to the source, and
 * a chosen date becomes the same `dueDate` pill the `@date` token inserts.
 * Without a date the todo inherits its daily note's day (spec §3.5).
 */
export function todoBlock(
  input: { text: string; url: string | null; date: string | null; time?: string | null; rule?: RepeatRule | null },
  todayStr: string,
  id: string = newId(),
): ProseMirrorJSON {
  const text: ProseMirrorJSON = input.url
    ? { type: 'text', text: input.text, marks: [{ type: 'link', attrs: { href: input.url } }] }
    : { type: 'text', text: input.text };
  const label = input.date ? formatDueLabel(input.date, todayStr) : '';
  const attrs = input.date && (input.time || input.rule) ? pillAttrs(input.date, label, input.rule ?? null, input.time) : { date: input.date, label };
  const inline: ProseMirrorJSON[] = input.date ? [text, { type: 'text', text: ' ' }, { type: 'dueDate', attrs }] : [text];
  return {
    type: 'taskList',
    content: [{ type: 'taskItem', attrs: { id, state: 'open', checked: false }, content: [{ type: 'paragraph', content: inline }] }],
  };
}

const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

/** The note titled `name` (any case), skipping daily notes and unsorted inbox captures. */
export function noteTitled(objects: AnnotoObject[], dailyNoteTypeId: string | null, name: string): NoteLink | null {
  const o = objects.find((x) => !x.inbox && x.typeId !== dailyNoteTypeId && norm(x.title) === norm(name));
  return o ? { id: o.id, title: o.title } : null;
}

/** The ask time as the host's calendar day ('Tue, Oct 13'). */
function localDay(iso: string): string {
  const d = new Date(iso);
  return shortDate(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
}

/** Adjacent plain text nodes become one, as the editor would store them. */
function joined(parts: ProseMirrorJSON[]): ProseMirrorJSON[] {
  return parts.reduce<ProseMirrorJSON[]>((out, p) => {
    const last = out[out.length - 1];
    if (p.type === 'text' && !p.marks && last?.type === 'text' && !last.marks) return [...out.slice(0, -1), { ...last, text: `${last.text}${p.text}` }];
    return [...out, p];
  }, []);
}

/**
 * The todo for a feed item with its history (LifeOS links, 2A): under the title, inside the
 * same todo, who asked, where and when, the project, a link back, the quote and the refs.
 * People and projects that already have a note become links, so the todo shows in its backlinks.
 */
export function feedTodoBlock(
  item: FeedItem,
  project: ProjectRef | null,
  date: string | null,
  todayStr: string,
  id: string,
  findNote: (name: string) => NoteLink | null,
): ProseMirrorJSON {
  const ask = isThread(item.data) ? item.data : null;
  const name = (n: string): ProseMirrorJSON => {
    const note = findNote(n);
    return note ? wikilinkNodeJSON(note.id, note.title) : { type: 'text', text: n };
  };
  const text = (t: string): ProseMirrorJSON => ({ type: 'text', text: t });
  const sep = text(' · ');

  const line: ProseMirrorJSON[] = [];
  if (item.who) line.push(name(item.who), ...(ask?.whoOrg ? [text(` (${ask.whoOrg})`)] : []), sep);
  // A promise found in a note links it, so the to-do shows in that note's backlinks.
  const noteId = ask?.noteId ?? null;
  line.push(noteId ? wikilinkNodeJSON(noteId, item.where ?? 'Note') : text(item.where ?? sourceLabel(item.source)));
  if (ask?.askedAt) line.push(sep, text(localDay(ask.askedAt)));
  if (project) line.push(sep, name(project.name));
  if (item.url) line.push(sep, { type: 'text', text: `Open in ${sourceLabel(item.source)} ↗`, marks: [{ type: 'link', attrs: { href: item.url } }] });

  const notes: ProseMirrorJSON[] = [{ type: 'paragraph', content: joined(line) }];
  if (ask?.excerpt) notes.push({ type: 'paragraph', content: [{ type: 'text', text: `“${ask.excerpt}”`, marks: [{ type: 'italic' }] }] });
  if (ask?.related.length) notes.push({ type: 'paragraph', content: [text(`also ${ask.related.join(', ')}`)] });

  // Something owed to the person is theirs to chase: the to-do says so.
  const title = item.data.kind === 'owed' && item.who ? `Follow up with ${item.who}: ${item.title}` : item.title;
  const list = todoBlock({ text: title, url: null, date }, todayStr, id);
  const [taskItem] = list.content!;
  return { ...list, content: [{ ...taskItem, content: [...taskItem.content!, ...notes] }] };
}
