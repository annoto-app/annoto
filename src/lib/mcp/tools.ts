import type { ProseMirrorJSON } from '../../types/domain';
import type { SearchHit } from '../db/SearchRepo';
import type { TaskState } from '../tasks/types';
import { newId } from '../db/ids';
import { docPlainText } from '../editor/doc';
import { titleLookup, withLiveLabels } from '../editor/wikilink';
import { sortFeed } from '../feed/sort';
import { noteTitled, todoBlock } from '../feed/todo';
import { LOCAL_SOURCE, noteOf } from '../home/promises';
import { isThread } from '../feed/types';
import { mutedForClients, withoutMuted } from '../feed/mutes';
import { baseSource, sourceFor } from '../feed/source';
import { appendViaOpenEditor } from '../editor/appendBlocks';
import { setTodoDue, setTodoState } from '../editor/doc';
import { describeRule, parseRule } from '../tasks/repeat';
import { isTime, TIME_RE } from '../tasks/time';
import { TASK_STATES } from '../tasks/types';
import type { PropertyValue } from '../types/propertyValues';
import { BLOCKS_SCHEMA, BlockInputError, calloutBlocks, tableBlocks, toggleBlocks, toNodes } from './blocks';
import { WRITING_GUIDE } from './writingGuide';
import { dayMeetings } from '../calendar/today';
import { noteForOccurrence, selfAddresses } from '../calendar/meetingNotes';
import { meetingPrep, prepPeople } from '../calendar/meetingPrep';
import { REFRESH_HOME_RULES } from './rules';
import type { McpDeps, McpScope, McpSession } from './protocol';

/** A tool input the caller got wrong — reported as an `isError` tool result, not a protocol error. */
export class ToolInputError extends Error {}

type Args = Record<string, unknown>;

export interface ToolDef {
  name: string;
  description: string;
  /** `feed` tools are available to both tokens; `full` tools only to the full token. */
  scope: McpScope;
  /** reads: writes nothing; adds: only adds to the notes (or fills the client's own Home rows); changes: can replace
   *  what the person wrote. */
  effect: 'reads' | 'adds' | 'changes';
  inputSchema: Record<string, unknown>;
  run(args: Args, deps: McpDeps, session: McpSession): Promise<Record<string, unknown>>;
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const SOURCE_RE = /^[a-z0-9][a-z0-9_-]{0,39}$/;
const SEARCH_LIMIT = 20;
const TASK_FILTERS = ['open', 'doing', 'done', 'not_done'] as const;
const PROMISE_FILTERS = ['open', 'closed', 'all'] as const;

function text(args: Args, key: string, max: number): string {
  const v = typeof args[key] === 'string' ? (args[key] as string).trim() : '';
  if (!v) throw new ToolInputError(`${key} is required`);
  if (v.length > max) throw new ToolInputError(`${key} must be at most ${max} characters`);
  return v;
}

function optText(args: Args, key: string, max: number): string | null {
  return args[key] === undefined || args[key] === null || args[key] === '' ? null : text(args, key, max);
}

function optDay(args: Args, key: string): string | null {
  const v = args[key];
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string' || !DAY_RE.test(v)) throw new ToolInputError(`${key} must be YYYY-MM-DD`);
  return v;
}

/** A time of day 'HH:MM' (24-hour, this computer's clock), or null when absent. */
function optTime(args: Args, key: string): string | null {
  const v = args[key];
  if (v === undefined || v === null || v === '') return null;
  if (!isTime(v)) throw new ToolInputError(`${key} must be HH:MM, 24-hour (e.g. 09:30)`);
  return v;
}

function optHttps(args: Args, key: string): string | null {
  const v = optText(args, key, 2000);
  if (v === null) return null;
  let protocol = '';
  try {
    protocol = new URL(v).protocol;
  } catch {
    // fall through to the error below
  }
  if (protocol !== 'https:') throw new ToolInputError(`${key} must be an https URL`);
  return v;
}

function paragraph(value: string): ProseMirrorJSON {
  return { type: 'paragraph', content: [{ type: 'text', text: value }] };
}

/** Store writes report failure via state.error instead of throwing; surface it so a failed write is never "ok". */
async function must(deps: McpDeps, write: Promise<unknown>): Promise<void> {
  await write;
  const err = deps.workspace.getState().error;
  if (err) throw new Error(err);
}

/** Agent blocks → editor nodes; a bad block is the caller's mistake, reported as isError. */
function nodesFrom(blocks: unknown, deps: McpDeps): { nodes: ProseMirrorJSON[]; taskIds: string[] } {
  const st = deps.workspace.getState();
  try {
    return toNodes(blocks, { today: deps.today(), findNote: (t) => noteTitled(st.objects, st.dailyNoteTypeId, t) });
  } catch (e) {
    if (e instanceof BlockInputError) throw new ToolInputError(e.message);
    throw e;
  }
}

/** Sets properties given by NAME, checked against the type's definitions (null clears one). */
async function setProperties(deps: McpDeps, objectId: string, raw: unknown): Promise<void> {
  if (raw === undefined || raw === null) return;
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new ToolInputError('properties must be an object of name → value');
  const st = deps.workspace.getState();
  const o = st.objects.find((x) => x.id === objectId);
  const defs = st.objectTypes.find((t) => t.id === o?.typeId)?.properties ?? [];
  const values: [string, PropertyValue][] = Object.entries(raw as Args).map(([name, v]) => {
    const def = defs.find((d) => d.name.toLowerCase() === name.toLowerCase());
    if (!def) throw new ToolInputError(`Unknown property "${name}". Available: ${defs.map((d) => d.name).join(', ') || 'none'}`);
    if (v === null) return [def.id, null];
    const bad = (what: string) => new ToolInputError(`${def.name} must be ${what}`);
    switch (def.kind) {
      case 'text': if (typeof v !== 'string') throw bad('text'); return [def.id, v];
      case 'number': if (typeof v !== 'number') throw bad('a number'); return [def.id, v];
      case 'checkbox': if (typeof v !== 'boolean') throw bad('true or false'); return [def.id, v];
      case 'date': if (typeof v !== 'string' || !DAY_RE.test(v)) throw bad('YYYY-MM-DD'); return [def.id, v];
      case 'label': if (typeof v !== 'string' || !(def.choices ?? []).includes(v)) throw bad(`one of ${(def.choices ?? []).join(', ')}`); return [def.id, v];
      default: throw bad('set in the app (object links are not supported here)');
    }
  });
  for (const [defId, v] of values) await must(deps, st.setPropertyValue(objectId, defId, v)); // all validated before any write
}

/** A stored repeat rule in words ('Every Monday'), or null. */
function describeStoredRule(raw: string | null | undefined): string | null {
  const rule = parseRule(raw);
  return rule ? describeRule(rule) : null;
}

/** `doc` without to-do `taskId`, nor a list it leaves empty. */
function withoutTodo(doc: ProseMirrorJSON, taskId: string): ProseMirrorJSON {
  const content = (doc.content ?? [])
    .filter((n) => !(n.type === 'taskItem' && n.attrs?.id === taskId))
    .map((n) => (n.content ? withoutTodo(n, taskId) : n))
    .filter((n) => n.type !== 'taskList' || (n.content?.length ?? 0) > 0);
  return { ...doc, content };
}

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties, required, additionalProperties: false });
const str = (description: string) => ({ type: 'string', description });
const day = (description: string) => ({ type: 'string', pattern: DAY_RE.source, description });
const has = (args: Args, key: string): boolean => Object.prototype.hasOwnProperty.call(args, key);

export const TOOLS: ToolDef[] = [
  {
    name: 'home_get_items',
    description: 'Current Home feed: the rules for refreshing it, the open items, the threads the person dismissed or converted (with closed_at), what they marked Not relevant (muted), and the project names already known (reuse them).',
    scope: 'feed',
    effect: 'reads',
    inputSchema: obj({}),
    async run(_args, deps, session) {
      const mutes = await deps.feedRepo.mutes();
      // An account sees its own rows and the person's promises, under the plain source names it writes them with.
      const own = (source: string) => source === LOCAL_SOURCE || sourceFor(baseSource(source), session.account ?? null) === source;
      const all = (await deps.feedRepo.all()).filter((i) => own(i.source));
      return {
        rules: REFRESH_HOME_RULES,
        // A muted row is out of the person's sight: it is listed under muted, not as open.
        open: sortFeed(withoutMuted(all, mutes)).map((i) => ({ source: baseSource(i.source), external_id: i.externalId, title: i.title, urgency: i.urgency, rank: i.rank, last_activity_at: i.lastActivityAt })),
        closed: all.filter((i) => i.status !== 'open').map((i) => ({ source: baseSource(i.source), external_id: i.externalId, closed_at: i.closedAt })),
        muted: mutedForClients(mutes, own),
        // Reusing these keeps project rows and stored ids stable across runs.
        known_projects: [...new Map(all.filter((i) => i.data.kind === 'project').map((i) => [i.externalId, { external_id: i.externalId, name: i.title }])).values()],
      };
    },
  },
  {
    name: 'home_set_items',
    description: 'Replace the Home feed items of one source with the complete current list. Items left out are treated as resolved.',
    scope: 'feed',
    effect: 'adds',
    inputSchema: obj({
      source: { type: 'string', pattern: SOURCE_RE.source, description: 'The connector\'s name in lowercase, e.g. "slack", "gmail", "linear".' },
      account: str('Whose data this is, so the person can tell accounts apart: the mailbox address for email, the workspace name for a chat or a tracker.'),
      items: {
        type: 'array',
        maxItems: 100,
        items: obj({
          kind: { type: 'string', enum: ['ask', 'owed', 'task', 'project'], description: 'ask = someone waiting on the person (chat, email); owed = the person waiting on someone (a reply, a file, a decision); task = a task from a tracker; project = what tasks belong to. Omitted = ask.' },
          external_id: str('Stable id of the thread/conversation/task in its source; for a project, the theme slug (e.g. "orion-pro").'),
          ask: str('ask: one action-first sentence, the person\'s language, ≤ 120 chars, no ids or status.'),
          title: str('task: the clean task title (no theme prefix, status or brackets). owed: what they owe, action-first, ≤ 120 chars. Items without kind: the ask.'),
          name: str('project: the theme as written, e.g. "Orion Pro".'),
          who: str('ask: who is asking (required). owed: who owes it (required).'),
          who_org: str('ask, owed: their company, when it helps.'),
          related: { type: 'array', maxItems: 3, items: { type: 'string' }, description: 'ask: short refs of tracker tasks it is about, e.g. "APP-2510".' },
          excerpt: str('ask, owed: the key sentence of the original message, verbatim, ≤ 280 chars.'),
          key: str('task: its key, e.g. "APP-2510".'),
          status: str('task: its status as the tracker names it.'),
          reason: { type: 'string', enum: ['due', 'updated', 'mentioned'], description: 'task: why it is on Today.' },
          project_id: str('task, ask: the slug of its project.'),
          project_name: str('task, ask: the name of its project.'),
          open_count: { type: 'integer', description: 'project: all open tasks assigned to the person.' },
          overdue_count: { type: 'integer', description: 'project: how many of those are overdue.' },
          next_due: day('project: the nearest due date.'),
          top_tasks: {
            type: 'array',
            maxItems: 5,
            description: 'project: its most urgent open tasks assigned to the person, most overdue first.',
            items: obj({ key: str('e.g. "APP-2509".'), title: str('Clean title.'), status: str('As the tracker names it.'), due: day('Due date.'), url: str('https link to the task.') }, ['title']),
          },
          where: str('Channel, "DM", list or sprint.'),
          url: str('https deep link to the item.'),
          urgency: { type: 'string', enum: ['now', 'today', 'later'] },
          rank: { type: 'integer', description: 'Order within the same urgency, 0 first.' },
          occurred_at: str('ask: ISO time the person asked. owed: ISO time the person asked for it or it was promised.'),
          last_activity_at: str('ISO time of the latest activity.'),
          due: day('Due date, when there is one.'),
        }, ['external_id']),
      },
    }, ['source', 'items']),
    async run(args, deps, session) {
      const source = typeof args.source === 'string' ? args.source : '';
      if (!SOURCE_RE.test(source)) throw new ToolInputError('source must be a lowercase id like "slack"');
      if (source === LOCAL_SOURCE) throw new ToolInputError(`source "${LOCAL_SOURCE}" is Annoto's own (promises found in the person's notes): use your connector's name`);
      const feed = deps.feed.getState();
      const account = session.account ?? null;
      // Two writers of one mailbox would list every ask twice.
      if (account === null && feed.accounts.some((a) => a.connectors.some((c) => c.source === source && c.on && c.ready))) {
        throw new ToolInputError(`An account in Settings › Home already fills "${source}": leave this source out`);
      }
      if (account !== null && !feed.accounts.some((a) => a.id === account)) throw new ToolInputError('This account was removed from Annoto: stop here');
      // Turned off while this run was already reading.
      if (feed.accounts.find((a) => a.id === account)?.connectors.some((c) => c.source === source && !c.on)) {
        throw new ToolInputError(`The person turned "${source}" off for this account: leave it out`);
      }
      return { ...(await feed.setItems(sourceFor(source, account), args.items, session.clientName, args.account)) };
    },
  },
  {
    name: 'search',
    description: 'Search the person\'s notes and objects. First those holding every word of the query (found_by "words"); then, when the person has turned on search by meaning, those that say it in other words or another language, nearest first (found_by "meaning"), with the passage that says it as the snippet. A question or a short phrase works best for those. `by_meaning` in the reply says whether they were looked for: when false, try other words yourself.',
    scope: 'full',
    effect: 'reads',
    inputSchema: obj({
      query: str('Words, a phrase or a question to search for.'),
      by_meaning: { type: 'boolean', description: 'false: only the notes holding the words. Default true.' },
    }, ['query']),
    async run(args, deps) {
      const st = deps.workspace.getState();
      const query = text(args, 'query', 200);
      const asked = args.by_meaning ?? true;
      if (typeof asked !== 'boolean') throw new ToolInputError('by_meaning must be true or false');
      const [byWords, near] = await Promise.all([st.searchHits(query), asked ? st.searchByMeaning(query) : null]);
      const result = (foundBy: 'words' | 'meaning') => (h: SearchHit) => {
        const typeId = st.objects.find((o) => o.id === h.objectId)?.typeId;
        return { id: h.objectId, title: h.title, type: st.objectTypes.find((t) => t.id === typeId)?.name ?? null, snippet: h.snippet, found_by: foundBy };
      };
      const listed = byWords.slice(0, SEARCH_LIMIT);
      const found = new Set(listed.map((h) => h.objectId));
      return {
        results: [...listed.map(result('words')), ...(near ?? []).filter((h) => !found.has(h.objectId)).map(result('meaning'))],
        by_meaning: near !== null,
      };
    },
  },
  {
    name: 'get_object',
    description: 'One object: title, type, property values by name, and its body as plain text (a table row per line, cells split by |). When the body has tables, `tables` holds them as table blocks, toggles are in `toggles` as toggle blocks, and callouts in `callouts` as callout blocks: the shapes create_object and update_object take.',
    scope: 'full',
    effect: 'reads',
    inputSchema: obj({ id: str('Object id from search or list_tasks.') }, ['id']),
    async run(args, deps) {
      const st = deps.workspace.getState();
      const id = text(args, 'id', 200);
      const o = st.objects.find((x) => x.id === id);
      if (!o) throw new ToolInputError(`No object with id ${id}`);
      const type = st.objectTypes.find((t) => t.id === o.typeId);
      const properties = Object.fromEntries((type?.properties ?? []).map((d) => [d.name, o.properties?.[d.id] ?? null]));
      const doc = withLiveLabels(await st.getDoc(o.id), titleLookup(st.objects));
      const tables = tableBlocks(doc);
      const toggles = toggleBlocks(doc);
      const callouts = calloutBlocks(doc);
      return {
        id: o.id, title: o.title, type: type?.name ?? null, properties, text: docPlainText(doc),
        ...(tables.length ? { tables } : {}), ...(toggles.length ? { toggles } : {}), ...(callouts.length ? { callouts } : {}),
      };
    },
  },
  {
    name: 'list_tasks',
    description: 'Tasks (todos and task objects), optionally filtered by state and by a due date before a day.',
    scope: 'full',
    effect: 'reads',
    inputSchema: obj({ state: { type: 'string', enum: [...TASK_FILTERS] }, due_before: day('Only tasks due strictly before this day.') }),
    async run(args, deps) {
      const state = args.state ?? 'not_done';
      if (!TASK_FILTERS.includes(state as (typeof TASK_FILTERS)[number])) throw new ToolInputError(`state must be one of ${TASK_FILTERS.join(', ')}`);
      const before = optDay(args, 'due_before');
      await deps.workspace.getState().loadTasks();
      const matches = (s: TaskState) => (state === 'not_done' ? s !== 'done' : s === state);
      return {
        tasks: deps.workspace.getState().tasks
          .filter((t) => matches(t.state) && (!before || (t.date !== null && t.date < before)))
          .map((t) => ({ id: t.taskId, text: t.text, state: t.state, date: t.date, time: t.time ?? null, repeat: describeStoredRule(t.repeat), source_title: t.sourceTitle, object_id: t.objectId })),
      };
    },
  },
  {
    name: 'list_promises',
    description: 'Commitments Annoto found in the person\'s own notes and meetings with the model on their computer, each with the note it came from: what the person promised someone (direction "mine") and what someone promised the person ("theirs"). Rows the person marked Not relevant are left out.',
    scope: 'full',
    effect: 'reads',
    inputSchema: obj({ status: { type: 'string', enum: [...PROMISE_FILTERS], description: 'open (default): still to keep, or still owed; closed: done or made a to-do, remembered 30 days; all.' } }),
    async run(args, deps) {
      const status = args.status ?? 'open';
      if (!PROMISE_FILTERS.includes(status as (typeof PROMISE_FILTERS)[number])) throw new ToolInputError(`status must be one of ${PROMISE_FILTERS.join(', ')}`);
      const objects = deps.workspace.getState().objects;
      const rows = withoutMuted(await deps.feedRepo.all(), await deps.feedRepo.mutes())
        .filter((i) => noteOf(i) !== null && (status === 'all' || (status === 'open') === (i.status === 'open')))
        .sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999') || a.occurredAt.localeCompare(b.occurredAt));
      return {
        promises: rows.map((i) => {
          const noteId = noteOf(i)!;
          return {
            direction: i.data.kind === 'ask' ? 'mine' : 'theirs', who: i.who, what: i.title, due: i.due,
            status: i.status === 'open' ? 'open' : i.status === 'converted' ? 'todo' : 'done',
            snoozed_until: i.snoozedUntil, found_at: i.occurredAt, closed_at: i.closedAt,
            quote: isThread(i.data) ? i.data.excerpt : null,
            // The note's title now; the one it had when the promise was found, if it is gone.
            note: { id: noteId, title: objects.find((o) => o.id === noteId)?.title ?? i.where },
          };
        }),
      };
    },
  },
  {
    name: 'get_daily',
    description: 'A daily note as plain text (today by default). Never creates a note.',
    scope: 'full',
    effect: 'reads',
    inputSchema: obj({ date: day('The day, default today.') }),
    async run(args, deps) {
      const date = optDay(args, 'date') ?? deps.today();
      const st = deps.workspace.getState();
      const note = st.objects.find((o) => o.typeId === st.dailyNoteTypeId && o.title === date);
      return { date, text: note ? docPlainText(withLiveLabels(await st.getDoc(note.id), titleLookup(st.objects))) : '' };
    },
  },
  {
    name: 'add_todo',
    description: 'Append a todo to today\'s daily note, optionally due on a day, at a time (the desktop app reminds then), and linking to a URL.',
    scope: 'full',
    effect: 'adds',
    inputSchema: obj({
      text: str('The todo.'),
      date: day('Due day.'),
      time: { type: 'string', pattern: TIME_RE.source, description: 'Time of day HH:MM, 24-hour, on this computer\'s clock: the desktop app reminds then. Without date, today.' },
      url: str('https link.'),
    }, ['text']),
    async run(args, deps, session) {
      const value = text(args, 'text', 500);
      const time = optTime(args, 'time');
      const date = optDay(args, 'date') ?? (time ? deps.today() : null); // a time needs a day: the daily note's
      const url = optHttps(args, 'url');
      const id = newId();
      const st = deps.workspace.getState();
      await st.captureBlock('today', value, todoBlock({ text: value, url, date, time }, deps.today(), id));
      await st.loadTasks();
      const { objects, dailyNoteTypeId } = deps.workspace.getState();
      const daily = objects.find((o) => o.typeId === dailyNoteTypeId && o.title === deps.today());
      const after = daily ? await st.noteState(daily.id) : null;
      // The day may not have been there before, or be edited as this runs: the day before the to-do is the day without it.
      const before = after && { ...after, doc: after.doc && withoutTodo(after.doc, id) };
      if (daily) await st.noteAiWrite({ client: session.clientName, action: 'add_todo', objectId: daily.id, detail: value, before });
      return { id };
    },
  },
  {
    name: 'capture_inbox',
    description: 'File a new note in the Inbox for the person to triage.',
    scope: 'full',
    effect: 'adds',
    inputSchema: obj({ title: str('Note title.'), text: str('Optional body.') }, ['title']),
    async run(args, deps, session) {
      const title = text(args, 'title', 200);
      const body = optText(args, 'text', 5000);
      const st = deps.workspace.getState();
      const known = new Set(st.objects.map((o) => o.id));
      await st.captureBlock('inbox', title, body ? paragraph(body) : null);
      const made = deps.workspace.getState().objects.find((o) => !known.has(o.id));
      if (made) await st.noteAiWrite({ client: session.clientName, action: 'create', objectId: made.id, before: null });
      return { ok: true };
    },
  },
  {
    name: 'create_object',
    description: 'Read get_writing_guide before writing a body. Create a new object of an existing type (not Daily Note). Body as rich `blocks` (preferred) or plain `text`; `properties` by name. Returns its id and the ids of the todos it created.',
    scope: 'full',
    effect: 'adds',
    inputSchema: obj({
      type_name: str('Existing type name, e.g. "Page".'),
      title: str('Title.'),
      text: str('Optional plain-text body (ignored when blocks are given).'),
      blocks: BLOCKS_SCHEMA,
      properties: { type: 'object', description: 'Property values by name, e.g. {"Type": "Personal", "Start": "2026-11-25"}. Label values must be one of the choices.' },
    }, ['type_name', 'title']),
    async run(args, deps, session) {
      const st = deps.workspace.getState();
      const wanted = text(args, 'type_name', 100).toLowerCase();
      const types = st.objectTypes.filter((t) => t.id !== st.dailyNoteTypeId);
      const type = types.find((t) => t.name.toLowerCase() === wanted);
      if (!type) throw new ToolInputError(`Unknown type. Available: ${types.map((t) => t.name).join(', ')}`);
      const body = optText(args, 'text', 5000);
      const rich = args.blocks === undefined ? null : nodesFrom(args.blocks, deps); // validate before creating anything
      const id = await st.createObjectTitled(text(args, 'title', 200), type.id);
      try {
        await setProperties(deps, id, args.properties);
        if (rich) await must(deps, st.saveDoc(id, { type: 'doc', content: rich.nodes }));
        else if (body) await must(deps, st.saveDoc(id, { type: 'doc', content: [paragraph(body)] }));
      } finally {
        // Also when it stopped half way: what it did write can be undone.
        await st.noteAiWrite({ client: session.clientName, action: 'create', objectId: id, before: null });
      }
      return { id, task_ids: rich?.taskIds ?? [] };
    },
  },
  {
    name: 'update_object',
    description: 'Read get_writing_guide before writing a body. Change an object (not a daily note): its title, properties by name, and/or its body. Blocks are appended at the end by default; mode "replace" rewrites the whole body. Returns the ids of the todos it created.',
    scope: 'full',
    effect: 'changes',
    inputSchema: obj({
      id: str('Object id from search, create_object or list_tasks.'),
      title: str('New title.'),
      properties: { type: 'object', description: 'Property values by name; null clears one.' },
      blocks: BLOCKS_SCHEMA,
      mode: { type: 'string', enum: ['append', 'replace'], description: 'append (default) or replace the body.' },
    }, ['id']),
    async run(args, deps, session) {
      const st = deps.workspace.getState();
      const id = text(args, 'id', 200);
      const o = st.objects.find((x) => x.id === id);
      if (!o) throw new ToolInputError(`No object with id ${id}`);
      if (o.typeId === st.dailyNoteTypeId) throw new ToolInputError('Daily notes are edited with add_todo');
      const mode = args.mode ?? 'append';
      if (mode !== 'append' && mode !== 'replace') throw new ToolInputError('mode must be append or replace');
      const title = optText(args, 'title', 200);
      const rich = args.blocks === undefined ? null : nodesFrom(args.blocks, deps); // validate before any write
      const before = await st.noteState(id);
      let written: ProseMirrorJSON | undefined;
      try {
        if (title) await must(deps, st.renameObject(id, title));
        await setProperties(deps, id, args.properties);
        if (rich && mode === 'replace') await must(deps, st.replaceDoc(id, { type: 'doc', content: rich.nodes }, 'ai'));
        if (rich && mode === 'append') {
          const doc = await st.getDoc(id);
          const longer = { ...doc, type: 'doc', content: [...(doc.content ?? []), ...rich.nodes] };
          if (appendViaOpenEditor(id, rich.nodes)) written = longer; // the editor saves it in a moment
          else await must(deps, st.replaceDoc(id, longer, 'ai'));
        }
      } finally {
        await st.noteAiWrite({ client: session.clientName, action: rich ? mode : 'details', objectId: id, before, doc: written });
      }
      return { id, task_ids: rich?.taskIds ?? [] };
    },
  },
  {
    name: 'update_task',
    description: 'Change a todo (from list_tasks): its state, its due day (null removes the day and its time) and/or its time (null removes the time).',
    scope: 'full',
    effect: 'changes',
    inputSchema: obj({
      id: str('Task id from list_tasks.'),
      state: { type: 'string', enum: [...TASK_STATES] },
      due: { type: ['string', 'null'], pattern: DAY_RE.source, description: 'Due day YYYY-MM-DD, or null to remove it.' },
      time: { type: ['string', 'null'], pattern: TIME_RE.source, description: 'Time of day HH:MM, 24-hour, on this computer\'s clock (the desktop app reminds then), or null to remove it. Goes on the due day: a todo without one needs due too.' },
    }, ['id']),
    async run(args, deps, session) {
      const st = deps.workspace.getState();
      const id = text(args, 'id', 200);
      await st.loadTasks();
      const task = deps.workspace.getState().tasks.find((t) => t.taskId === id);
      if (!task) throw new ToolInputError(`No task with id ${id}`);
      if (task.kind === 'object') throw new ToolInputError('This task is an object: change it with update_object properties');
      const state = args.state ?? null;
      if (state !== null && !TASK_STATES.includes(state as (typeof TASK_STATES)[number])) throw new ToolInputError(`state must be one of ${TASK_STATES.join(', ')}`);
      const hasDue = has(args, 'due');
      const hasTime = has(args, 'time');
      const due = hasDue ? optDay(args, 'due') : task.date;
      const time = hasTime ? optTime(args, 'time') : undefined;
      if (state === null && !hasDue && !hasTime) throw new ToolInputError('Give state, due and/or time');
      if (time && !due) throw new ToolInputError('A time goes on the due day, and this todo has none: give due too');
      let doc = await st.getDoc(task.objectId);
      if (state !== null) doc = setTodoState(doc, id, state as (typeof TASK_STATES)[number], deps.today());
      if (hasDue || hasTime) doc = setTodoDue(doc, id, due, time, deps.today());
      const before = await st.noteState(task.objectId);
      await must(deps, st.replaceDoc(task.objectId, doc));
      await st.noteAiWrite({ client: session.clientName, action: 'edit_todo', objectId: task.objectId, detail: task.text, before });
      return { id, state: state ?? task.state, due, time: due ? (time === undefined ? task.time ?? null : time) : null };
    },
  },
  {
    name: 'get_meeting_prep',
    description: 'Prep for the meetings on a day in the person\'s calendars (today by default), as their Daily note shows it: for each meeting, who it is with, the earlier meetings and notes with those people, the open to-dos that name them or came out of their meetings, and the summary and decisions of the last meeting with them. Open any id with get_object. Read only.',
    scope: 'full',
    effect: 'reads',
    inputSchema: obj({ date: day('The day, default today.') }),
    async run(args, deps) {
      const date = optDay(args, 'date') ?? deps.today();
      await Promise.all([deps.calendar.getState().loadDay(date), deps.workspace.getState().loadTasks()]);
      const cal = deps.calendar.getState();
      const st = deps.workspace.getState();
      const self = selfAddresses(cal.calendars);
      const titleOf = (id: string) => st.objects.find((o) => o.id === id)?.title ?? '';
      const { meetings } = dayMeetings(cal.days[date] ?? [], cal.calendars, date, new Date());
      return {
        date,
        meetings: await Promise.all(meetings.map(async ({ occ }) => {
          const noteId = noteForOccurrence(occ, date, st.objects, st.objectTypes, cal.noteLinks);
          const personIds = prepPeople(occ.attendees, noteId, st.objects, st.objectTypes, cal.memory, self);
          const { meetings: earlier, notes, todos, lastTime } = await meetingPrep(st, { personIds, day: date, noteId });
          return {
            title: occ.title,
            start: occ.start,
            end: occ.end,
            note_id: noteId,
            // Names only: attendee addresses stay in Annoto.
            attendees: occ.attendees.filter((a) => !a.email || !self.has(a.email)).map((a) => a.name),
            people: personIds.map((id) => ({ id, title: titleOf(id) })),
            earlier_meetings: earlier,
            notes: notes.map(({ id, title }) => ({ id, title })),
            open_todos: todos.map((t) => ({ id: t.taskId, text: t.text, due: t.date, object_id: t.objectId, source_title: t.sourceTitle })),
            last_time: lastTime && { note_id: lastTime.noteId, title: lastTime.title, date: lastTime.date, summary: lastTime.summary, decisions: lastTime.decisions },
          };
        })),
      };
    },
  },
  {
    name: 'get_writing_guide',
    description: 'How to write pages in Annoto: logic, plain sentences, AI tells to remove, page shapes, when to use each native block. Read it before create_object or update_object with blocks.',
    scope: 'full',
    effect: 'reads',
    inputSchema: obj({}),
    async run() {
      return { guide: WRITING_GUIDE };
    },
  },
];
