import { createTauriClient } from '../lib/db/tauriClient';
import { runMigrations } from '../lib/db/migrations';
import { createRepos } from '../lib/db/index';
import { createWorkspaceStore } from '../stores/useWorkspaceStore';
import { toNodes } from '../lib/mcp/blocks';
import { newId } from '../lib/db/ids';
import { todayIso } from '../lib/date/day';
import { ensureMeetingType } from '../lib/calendar/meetingNotes';
import { turnParagraphs } from '../lib/listen/transcript';
import { SAMPLE_SECONDS, sampleLines, sampleMoments, samplePeaks, silentWav } from './sampleRecording';
import type { ProseMirrorJSON, PropertyDef } from '../types/domain';
import { pillAttrs } from '../lib/editor/repeatTodo';
import type { FeedRepo } from '../lib/db/FeedRepo';
import { LOCAL_SOURCE, promiseInputs } from '../lib/home/promises';

/** A day `n` from today, YYYY-MM-DD in local time. */
function day(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const prop = (name: string, kind: PropertyDef['kind'], extra: Partial<PropertyDef> = {}): PropertyDef => ({ id: newId(), name, kind, ...extra });

/** Synthetic workspace for the browser preview: a few types, linked notes, tasks across
 *  dates and states, captures, tags and collections. Runs once per dev-server database. */
export async function seedPreview(): Promise<void> {
  const client = await createTauriClient();
  await runMigrations(client);
  const repos = createRepos(client);
  const types = await repos.objectTypes.findAll();
  const pageTypeId = types.find((t) => t.name === 'Page')!.id;
  const s = createWorkspaceStore(repos, pageTypeId);
  await s.getState().loadObjectTypes();
  await s.getState().loadObjects();
  if (s.getState().objects.length > 0) return; // already seeded on this server

  const st = () => s.getState();
  const projectStatus = prop('Status', 'label', { choices: ['Todo', 'Doing', 'Done'] });
  const projectDue = prop('Due', 'date');
  const personRole = prop('Role', 'text');
  const personEmail = prop('Email', 'text');
  const bookAuthor = prop('Author', 'text');
  const bookRating = prop('Rating', 'number');

  const project = await st().createType({ name: 'Project', icon: 'box', color: 'orange' });
  const person = await st().createType({ name: 'Person', icon: 'user', color: 'violet' });
  const book = await st().createType({ name: 'Book', icon: 'book', color: 'amber' });
  const projectOwner = prop('Owner', 'object', { targetTypeId: person });
  await st().updateType(project, { properties: [projectStatus, projectDue, projectOwner] });
  await st().updateType(person, { properties: [personRole, personEmail] });
  await st().updateType(book, { properties: [bookAuthor, bookRating] });
  await st().loadObjectTypes();

  const make = async (typeId: string, title: string) => st().createObject(typeId, title);
  const ada = await make(person, 'Ada Lovelace');
  const sam = await make(person, 'Sam Lee');
  const maya = await make(person, 'Maya Chen');
  const web = await make(project, 'Website relaunch');
  const kitchen = await make(project, 'Kitchen renovation');
  const q1 = await make(project, 'Q1 planning');
  const pragmatic = await make(book, 'The Pragmatic Programmer');
  const systems = await make(book, 'Thinking in Systems');
  await make(book, 'A Pattern Language');
  const reading = await make(pageTypeId, 'Reading list');
  const garden = await make(pageTypeId, 'Garden plan');
  const review = await make(pageTypeId, 'Friday retro');
  const offsite = await make(pageTypeId, 'Ideas for the offsite');
  await st().loadObjects();

  const set = (id: string, def: PropertyDef, v: string | number | string[]) => st().setPropertyValue(id, def.id, v);
  await set(ada, personRole, 'Design lead'); await set(ada, personEmail, 'ada@example.com');
  await set(sam, personRole, 'Engineer'); await set(sam, personEmail, 'sam@example.com');
  await set(maya, personRole, 'Product manager');
  await set(web, projectStatus, 'Doing'); await set(web, projectDue, day(5)); await set(web, projectOwner, [ada]);
  await set(kitchen, projectStatus, 'Todo'); await set(kitchen, projectDue, day(21)); await set(kitchen, projectOwner, [sam]);
  await set(q1, projectStatus, 'Done'); await set(q1, projectDue, day(-10));
  await set(pragmatic, bookAuthor, 'Andrew Hunt, David Thomas'); await set(pragmatic, bookRating, 5);
  await set(systems, bookAuthor, 'Donella Meadows'); await set(systems, bookRating, 4);

  const titles = new Map(st().objects.map((o) => [o.title.toLowerCase(), { id: o.id, title: o.title }]));
  const ctx = { today: todayIso(), findNote: (t: string) => titles.get(t.toLowerCase()) ?? null };
  const write = (id: string, blocks: unknown[], reason?: 'ai') =>
    st().saveDoc(id, { type: 'doc', content: toNodes(blocks, ctx).nodes }, undefined, reason);

  // Two earlier drafts, so the version history has something to show: each stood still, then the next replaced it.
  const backdate = (id: string, hours: number) =>
    client.execute('UPDATE object_docs SET updated_at = ? WHERE object_id = ?', [new Date(Date.now() - hours * 3_600_000).toISOString(), id]);
  const draft = async (hours: number, text: string, goals: string[] = []) => {
    await write(web, [
      { type: 'paragraph', text },
      ...(goals.length ? [{ type: 'heading', level: 2, text: 'Goals', icon: 'target' }, { type: 'bullets', items: goals }] : []),
    ]);
    await backdate(web, hours);
  };
  await draft(170, 'We need a new website before the campaign.');
  await draft(120, 'We need a new website before the summer campaign. [[Ada Lovelace]] owns design.');
  await draft(75, 'We need a new website before the summer campaign. [[Ada Lovelace]] owns design. The blog stays on the old CMS for now.', ['Cut the homepage load time']);
  await write(web, [
    { type: 'paragraph', text: 'Ship the new marketing site before the summer campaign. [[Ada Lovelace]] owns design.' },
    { type: 'heading', level: 2, text: 'Goals', icon: 'target' },
    { type: 'bullets', items: ['Cut the homepage load time', 'Move the blog off the old CMS'] },
  ], 'ai');
  await backdate(web, 50);
  await write(web, [
    { type: 'paragraph', text: 'Ship the new marketing site before the spring campaign. [[Ada Lovelace]] owns design, [[Sam Lee]] the build.' },
    { type: 'heading', level: 2, text: 'Goals', icon: 'target' },
    { type: 'bullets', items: ['Cut the homepage load time in half', 'Move the blog off the old CMS', 'A new pricing page'] },
  ]);
  await backdate(web, 3);
  const [pulled] = await client.select<{ updated_at: string }>('SELECT updated_at FROM object_docs WHERE object_id = ?', [web]);
  await repos.versions.noteWriter(web, 'b7c41e9f-phone', pulled.updated_at); // as if it came from another device
  await write(web, [
    { type: 'paragraph', text: 'Ship the new marketing site before the spring campaign. [[Ada Lovelace]] owns design, [[Sam Lee]] the build.' },
    { type: 'heading', level: 2, text: 'Goals', icon: 'target' },
    { type: 'bullets', items: ['Cut the homepage load time in half', 'One clear call to action per page', 'Move the blog off the old CMS'] },
    { type: 'heading', level: 2, text: 'Next steps' },
    { type: 'tasks', items: [
      { text: 'Hero copy for the homepage', due: day(-2) },
      { text: 'Review the new navigation with **Ada**', due: day(0), state: 'doing' },
      { text: 'Set up redirects for old blog URLs', due: day(3) },
      { text: 'Pick the analytics provider', state: 'done' },
    ] },
    { type: 'decision', name: 'Which CMS for the blog?', options: [
      { title: 'Keep the old CMS', pros: ['No migration'], cons: ['Slow', 'No previews'] },
      { title: 'Markdown in the repo', pros: ['Fast', 'Versioned'], cons: ['Editors need Git'] },
    ], chosen: 'Markdown in the repo', why: 'Speed matters more than the editing UI for now.' },
    { type: 'tracker', name: 'Pages migrated', value: 7, goal: 12 },
    { type: 'link', url: 'https://example.com/brand-guidelines', title: 'Brand guidelines', desc: 'Colours, type and logo usage' },
  ]);
  await write(kitchen, [
    { type: 'paragraph', text: 'Budget is fixed; timeline is not. Start after the holidays.' },
    { type: 'checklist', name: 'Before demolition', items: ['Measure the window', { text: 'Call the plumber', due: day(-1) }, { text: 'Pick tiles for the backsplash', due: day(4) }] },
    { type: 'quote', text: 'Measure twice, cut once.' },
  ]);
  await write(reading, [
    { type: 'paragraph', text: 'Books to read this winter, roughly in order.' },
    { type: 'numbered', items: ['[[Thinking in Systems]]', '[[The Pragmatic Programmer]]', 'A Pattern Language'] },
    { type: 'embed', title: 'The Pragmatic Programmer' },
  ]);
  await write(garden, [
    { type: 'heading', level: 2, text: 'Spring' },
    { type: 'tasks', items: [{ text: 'Order seeds', due: day(1) }, { text: 'Fix the fence by the shed', due: day(9) }] },
    { type: 'divider' },
    { type: 'paragraph', text: 'Tomatoes did *well* in the south bed last year; move the herbs to pots. Ask Sam Lee about wood for the fence.' },
  ]);
  await write(review, [
    { type: 'heading', level: 2, text: 'What went well', icon: 'pen' },
    { type: 'bullets', items: ['Shipped the pricing page', 'Kept Friday afternoons free', 'Website relaunch: the homepage copy is a week late'] },
    { type: 'heading', level: 2, text: 'What to change', icon: 'history' },
    { type: 'tasks', items: [{ text: 'Send the quarterly report', due: day(0) }, { text: 'Book the offsite venue', due: day(-4) }] },
  ]);
  // Long enough to scroll, with headings: shows the note outline.
  await write(offsite, [
    { type: 'paragraph', text: 'Two days away from the office in spring, for the whole team. [[Maya Chen]] collects ideas until the end of the month.' },
    { type: 'heading', level: 2, text: 'Where' },
    { type: 'paragraph', text: 'Somewhere we can reach by train in under three hours, with one big room and a few small ones for breakouts.' },
    { type: 'bullets', items: ['A farmhouse in the hills', 'A lake hotel with a meeting room', 'A city venue with good food nearby'] },
    { type: 'toggle', text: 'Places we ruled out', blocks: [
      { type: 'bullets', items: ['The castle: no rooms for breakouts', 'The beach house: four hours by train'] },
    ] },
    { type: 'heading', level: 2, text: 'Agenda' },
    { type: 'heading', level: 3, text: 'Day one' },
    { type: 'paragraph', text: 'Morning: where we are, what we shipped, what we learned. Afternoon: one long walk, then small groups on the hardest problem of the year.' },
    { type: 'paragraph', text: 'Evening: dinner together, no talks.' },
    { type: 'heading', level: 3, text: 'Day two' },
    { type: 'paragraph', text: 'Plans for the next quarter, written by the groups from day one, then a short vote on what to start first.' },
    { type: 'bullets', items: ['Each group gets twenty minutes', 'Questions after every plan', 'A written summary by the end of the week'] },
    { type: 'heading', level: 2, text: 'Budget' },
    { type: 'paragraph', text: 'Travel, two nights and meals for twelve people. Keep a margin for a second venue if the first one cancels.' },
    { type: 'paragraph', text: 'Ask finance about the limit before booking anything.' },
    { type: 'heading', level: 2, text: 'Open questions' },
    { type: 'bullets', items: ['Do partners join the dinner?', 'Who runs the vote?', 'Do we need a facilitator for the groups?'] },
    { type: 'paragraph', text: 'Sam Lee offered to book the train tickets once the place is set.' },
  ]);
  await write(sam, [{ type: 'paragraph', text: 'Prefers async updates. Working on [[Website relaunch]] and [[Kitchen renovation]].' }]);

  // Last week's Design sync, with its summary: today's meetings with Ada and Sam show it as Prep.
  const meeting = await ensureMeetingType(s);
  const meetingNote = async (title: string, on: string, people: string[]) => {
    const id = await make(meeting.id, title);
    await st().setPropertyValue(id, meeting.properties.find((p) => p.kind === 'date')!.id, on);
    await st().setPropertyValue(id, meeting.properties.find((p) => p.kind === 'object')!.id, people);
    return id;
  };
  await write(await meetingNote('Relaunch kickoff', day(-21), [ada, maya]), [{ type: 'paragraph', text: 'Scope, owners and the spring deadline.' }]);
  const lastSync = await meetingNote('Design sync', day(-7), [ada, sam]);
  const startedAt = `${day(-7)}T10:00:00`;
  const attachmentId = await st().saveAttachment(silentWav(SAMPLE_SECONDS), 'Design sync.wav');
  await st().saveDoc(lastSync, { type: 'doc', content: [
    { type: 'meetingRecording', content: turnParagraphs(sampleLines, new Date(startedAt)), attrs: {
      recordingId: 'rec-preview', attachmentId, title: '', duration: SAMPLE_SECONDS, peaks: samplePeaks, startedAt, lines: sampleLines, moments: sampleMoments,
      summary: 'The homepage keeps one call to action. Ada sends the final hero mockups by Thursday; Sam starts the redirects once they are in.',
    } },
    ...toNodes([
      { type: 'decision', name: 'Navigation', options: [{ title: 'Mega menu' }, { title: 'Five top links' }], chosen: 'Five top links', why: 'Fewer choices on small screens.' },
      { type: 'tasks', items: [{ text: 'Send Sam the final hero mockups', due: day(1) }, { text: 'Share the analytics plan', state: 'done' }] },
    ], ctx).nodes,
  ] });

  await st().saveDaily(todayIso(), { type: 'doc', content: toNodes([
    { type: 'paragraph', text: 'Quiet morning. Prep for the [[Website relaunch]] review at 5.' },
    { type: 'tasks', items: ['Reply to Maya about the offsite', { text: 'Draft the launch email', state: 'doing' }, { text: 'Water the plants', state: 'done' }] },
  ], ctx).nodes });
  await st().saveDaily(day(-1), { type: 'doc', content: toNodes([{ type: 'paragraph', text: 'Long day of interviews.' }], ctx).nodes });

  await seedWeek(s, { make, ctx, pageTypeId, people: { ada, sam, maya }, feed: repos.feed });

  for (const text of ['Look into standing desks', 'Gift idea for Maya: a good fountain pen', 'https://example.com/article-on-calm-software']) {
    await st().captureToInbox(text);
  }
  await st().addTag(web, 'design');
  await st().addTag(web, 'work');
  await st().addTag(garden, 'home');
  await st().addTag(kitchen, 'home');
  await st().addTag(reading, 'reading');

  const active = await st().createCollectionDef('Active projects');
  await st().updateCollectionDef(active, {
    icon: 'box', color: 'orange',
    source: { entity: 'object', typeIds: [project] },
    views: [
      { id: 'v-table', name: 'Table', surface: 'table', cols: ['title', projectStatus.id, projectDue.id, projectOwner.id] },
      { id: 'v-board', name: 'Board', surface: 'board', group: [projectStatus.id] },
    ],
  });
  const library = await st().createCollectionDef('Library');
  await st().updateCollectionDef(library, {
    icon: 'book', color: 'amber',
    source: { entity: 'object', typeIds: [book] },
    views: [{ id: 'v-gallery', name: 'Gallery', surface: 'gallery' }, { id: 'v-table', name: 'Table', surface: 'table', cols: ['title', bookAuthor.id, bookRating.id] }],
  });
}

type Store = ReturnType<typeof createWorkspaceStore>;
type Ctx = Parameters<typeof toNodes>[1];

/** The last to-do of `nodes`, repeating every day from its date. */
function repeatLast(nodes: ProseMirrorJSON[]): ProseMirrorJSON[] {
  const pill = (n: ProseMirrorJSON): ProseMirrorJSON =>
    n.type === 'dueDate' ? { ...n, attrs: { ...n.attrs, ...pillAttrs(String(n.attrs?.date), '', { freq: 'daily', interval: 1 }) } } : { ...n, content: n.content?.map(pill) };
  return nodes.map((list) => (list.type === 'taskList' && list.content
    ? { ...list, content: [...list.content.slice(0, -1), pill(list.content[list.content.length - 1])] }
    : list));
}

/** This week, for the Weekly review: a repeating to-do ticked on the days before, and meetings with notes and a summary. */
async function seedWeek(ws: Store, s: { make: (typeId: string, title: string) => Promise<string>; ctx: Ctx; pageTypeId: string; people: Record<'ada' | 'sam' | 'maya', string>; feed: FeedRepo }): Promise<void> {
  const st = () => ws.getState();
  const routine = await s.make(s.pageTypeId, 'Morning routine');
  const stretch = (n: number, state: 'open' | 'done') => ({ text: 'Stretch for ten minutes', due: day(n), state });
  await st().saveDoc(routine, { type: 'doc', content: repeatLast(toNodes([
    { type: 'paragraph', text: 'Small things, every morning.' },
    { type: 'tasks', items: [stretch(-3, 'done'), stretch(-2, 'done'), stretch(-1, 'done'), stretch(0, 'open')] },
  ], s.ctx).nodes) });

  const meetingType = await ensureMeetingType(ws);
  const meeting = meetingType.id;
  const date = meetingType.properties.find((p) => p.kind === 'date')!;
  const people = meetingType.properties.find((p) => p.kind === 'object')!;
  // Matched to the calendar's "Budget review" two days ago by its title and day.
  const budget = await s.make(meeting, 'Budget review');
  await st().setPropertyValue(budget, date.id, day(-2));
  await st().setPropertyValue(budget, people.id, [s.people.maya, s.people.sam]);
  const summary = 'The offsite budget stays at twelve people and two nights. You send Maya the final headcount in two days; Maya checks the limit with finance by Friday; Sam books the train once the venue is set.';
  const recording = {
    type: 'meetingRecording',
    attrs: { recordingId: 'preview-budget', attachmentId: null, title: 'Budget review', duration: 1680, peaks: null, startedAt: null, lines: null, summary, moments: null },
    content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Maya: Twelve people, two nights, that is the plan.' }] }],
  };
  await st().saveDoc(budget, { type: 'doc', content: [...toNodes([{ type: 'paragraph', text: 'Numbers for the offsite.' }], s.ctx).nodes, recording] });
  // What the writing model finds in that summary (lib/home/promises): Waiting on you and on others without an AI.
  const found = [
    { direction: 'mine' as const, who: 'Maya', what: 'Send the final headcount', due: day(0), quote: 'You send Maya the final headcount in two days' },
    { direction: 'theirs' as const, who: 'Sam', what: 'Book the train', due: null, quote: 'Sam books the train once the venue is set' },
  ];
  const note = { id: budget, title: 'Budget review', day: day(-2), people: ['Maya Chen', 'Sam Lee'] };
  await s.feed.applySnapshot(LOCAL_SOURCE, promiseInputs(found, note, [], new Date(Date.now() - 2 * 864e5).toISOString(), newId), null);
  // A meeting no calendar holds.
  const coffee = await s.make(meeting, 'Coffee with Ada');
  await st().setPropertyValue(coffee, date.id, day(-4));
  await st().setPropertyValue(coffee, people.id, [s.people.ada]);
}
