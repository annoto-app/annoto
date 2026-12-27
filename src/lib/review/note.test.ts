import { describe, expect, it } from 'vitest';
import { createTestClient } from '../db/testClient';
import { runMigrations } from '../db/migrations';
import { createRepos } from '../db/index';
import { createWorkspaceStore } from '../../stores/useWorkspaceStore';
import type { ProseMirrorJSON } from '../../types/domain';
import type { TaskItem } from '../tasks/types';
import { findWeekType, keepWeekAsNote, weekNoteDoc, weekNoteOf, weekNoteTitle, type NoteInput } from './note';

const MONDAY = '2026-11-30';
const task = (text: string, state: TaskItem['state'], date: string, objectId = 'offsite', sourceTitle = 'Offsite'): TaskItem => ({
  taskId: text, objectId, text, state, date, kind: 'todo', sourceTitle, sourceTypeId: 'page',
});
const input = (extra: Partial<NoteInput> = {}): NoteInput => ({
  start: MONDAY, tasks: { done: [], overdue: [], open: [] }, meetings: [], people: [], created: [], edited: [], recap: null, ...extra,
});

/** The doc as lines of text, links as [[title]], to read its shape at a glance. */
function lines(doc: ProseMirrorJSON): string[] {
  const inline = (n: ProseMirrorJSON): string => (n.type === 'wikilink' ? `[[${String(n.attrs?.label)}]]` : n.text ?? (n.content ?? []).map(inline).join(''));
  const block = (n: ProseMirrorJSON): string[] => {
    if (n.type === 'heading') return [`${'#'.repeat(Number(n.attrs?.level))} ${inline(n)}`];
    if (n.type === 'bulletList') return (n.content ?? []).map((li) => `- ${inline(li)}`);
    return [inline(n)];
  };
  return (doc.content ?? []).flatMap(block);
}

async function setup() {
  const db = createTestClient();
  await runMigrations(db);
  const repos = createRepos(db);
  const pageTypeId = (await repos.objectTypes.findAll()).find((t) => t.name === 'Page')!.id;
  const ws = createWorkspaceStore(repos, pageTypeId);
  await ws.getState().loadObjectTypes();
  await ws.getState().loadObjects();
  return { ws, repos };
}

describe('the week kept as a note', () => {
  it('is titled by its ISO week and that week’s year', () => {
    expect(weekNoteTitle(MONDAY)).toBe('Week 49, 2026');
    expect(weekNoteTitle('2026-12-28')).toBe('Week 53, 2026');
    expect(weekNoteTitle('2027-01-04')).toBe('Week 1, 2027');
  });

  it('holds the sentence, the recap, the sections with links, and a place to write', () => {
    const doc = weekNoteDoc(input({
      tasks: {
        done: [{ task: task('Stretch', 'done', '2026-12-01', 'routine', 'Morning routine'), times: 3 }],
        overdue: [task('Book the venue', 'open', '2026-12-02')],
        open: [],
      },
      meetings: [
        { title: 'Budget call', day: '2026-12-01', time: '10:00–10:30', noteId: 'budget', summary: 'Ines owns the budget.' },
        { title: 'Lunch', day: '2026-12-03', time: '12:00–13:00', noteId: null, summary: null },
      ],
      people: [{ id: 'ines', title: 'Ines Park', meetings: 2 }, { id: 'noor', title: 'Noor Haddad', meetings: 1 }],
      created: [{ id: 'garden', title: 'Garden plan' }],
      edited: [{ id: 'offsite', title: 'Offsite', days: 3 }],
      recap: 'A calm week.',
    }));
    expect(lines(doc).map((l) => l.replace(/\s/g, ' '))).toEqual([
      'Nov 30 – Dec 6, 2026 · 1 to-do done, 1 overdue, 2 meetings with 2 people and 1 new note.',
      '## Recap',
      'A calm week.',
      '## To-dos',
      '### Done (1)',
      '- Stretch (×3) · [[Morning routine]]',
      '### Overdue (1)',
      '- Book the venue (Wed, Dec 2) · [[Offsite]]',
      '## Meetings (2)',
      '- Tue 10:00 · [[Budget call]]: Ines owns the budget.',
      '- Thu 12:00 · Lunch',
      '## People met',
      '[[Ines Park]] ×2, [[Noor Haddad]]',
      '## Notes',
      '### New (1)',
      '- [[Garden plan]]',
      '### Most edited (1)',
      '- [[Offsite]] · 3 days',
      '## Thoughts',
      '',
    ]);
  });

  it('of a quiet week is the sentence and the place to write', () => {
    expect(lines(weekNoteDoc(input())).map((l) => l.replace(/\s/g, ' '))).toEqual(['Nov 30 – Dec 6, 2026 · A quiet week: nothing dated, met or written.', '## Thoughts', '']);
  });

  it('makes the Weekly review type on first use, one note per week, and links what it names', async () => {
    const { ws, repos } = await setup();
    const person = await ws.getState().createType({ name: 'Person' });
    const ines = await ws.getState().createObjectTitled('Ines Park', person);
    const id = await keepWeekAsNote(ws, input({ people: [{ id: ines, title: 'Ines Park', meetings: 1 }] }));

    const type = findWeekType(ws.getState().objectTypes)!;
    expect(type.properties.map((p) => [p.name, p.kind])).toEqual([['Date', 'date']]);
    const note = ws.getState().objects.find((o) => o.id === id)!;
    expect(note.title).toBe('Week 49, 2026');
    expect(weekNoteOf(ws.getState().objects, ws.getState().objectTypes, MONDAY)?.id).toBe(id);
    expect((await ws.getState().getBacklinks(ines)).map((b) => b.sourceObjectId)).toContainEqual(id);

    // Kept again: the same note, as the person left it, and no second type.
    await ws.getState().saveDoc(id, { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Mine now.' }] }] });
    expect(await keepWeekAsNote(ws, input({ recap: 'Something else.' }))).toBe(id);
    expect(lines(await repos.objectDocs.get(id) as ProseMirrorJSON)).toEqual(['Mine now.']);
    expect(ws.getState().objectTypes.filter((t) => t.name === 'Weekly review')).toHaveLength(1);
    // The same week, started on its Sunday: the same note.
    expect(await keepWeekAsNote(ws, input({ start: '2026-11-29' }))).toBe(id);
    // Another week: a note of its own.
    expect(await keepWeekAsNote(ws, input({ start: '2026-12-07' }))).not.toBe(id);
  });

  it('adds a Date to a Weekly review type made by hand without one', async () => {
    const { ws } = await setup();
    await ws.getState().createType({ name: 'weekly review' });
    const id = await keepWeekAsNote(ws, input());
    expect(weekNoteOf(ws.getState().objects, ws.getState().objectTypes, MONDAY)?.id).toBe(id);
  });
});
