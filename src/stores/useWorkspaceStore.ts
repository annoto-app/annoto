import { isBuiltinCollection } from '../lib/collections/collectionSeeds';
import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import type { Repos } from '../lib/db/index';
import { UNSYNCED_DEVICE, type SyncConflict } from '../lib/db/ConflictRepo';
import type { AnnotoObject, ProseMirrorJSON, TemplateSet, Backlink, ObjectType, PropertyDef, IncomingRelation, Tag } from '../types/domain';
import { extractLinkEdges, titleLookup, withLiveLabels, type TitleOf } from '../lib/editor/wikilink';
import { getValue, setValueInMap, type PropertyValue } from '../lib/types/propertyValues';
import { extractRelations } from '../lib/types/objectRelations';
import { applyConversion, computeDefaultMapping, type ConversionMapping } from '../lib/types/typeConversion';
import { todayIso } from '../lib/date/day';
import { dailyObjectId, newId } from '../lib/db/ids';
import type { SearchHit } from '../lib/db/SearchRepo';
import type { Attachment } from '../lib/db/AttachmentRepo';
import type { RestoreResult, TrashEntry } from '../lib/db/TrashRepo';
import { relinkRestored } from '../lib/db/relinkRestored';
import { blobToBase64 } from '../lib/media/media';
import { emptyDoc } from '../lib/editor/content';
import {
  addTemplate, instantiateTemplate, isBlankDoc, objectFromTemplate, pickTemplate, shouldApplyTemplate, templateFromObject, templateVars,
} from '../lib/editor/template';
import { docPlainText, extractTodos, extractDatedLines, linkTodo, setTodoDue, setTodoState, promoteTodoToEmbed, todoContexts, unlinkTodo, type DatedLine } from '../lib/editor/doc';
import { nextTaskState } from '../lib/tasks/types';
import type { TaskDue, TaskFiling, TaskItem, TaskState } from '../lib/tasks/types';
import {
  findStatusLabelDef,
  labelChoiceForState,
  objectTaskState,
} from '../lib/tasks/statusLabel';
import { buildCarriedProperties } from '../lib/tasks/promote';
import type { CollectionDef, EngineData } from '../lib/collections/types';
import type { RemovedCollectionDef } from '../lib/db/CollectionDefRepo';
import { runCollection } from '../lib/collections/engine';
import { resolveSelfTree } from '../lib/collections/selfFilter';
import { taskItemsToRows } from '../lib/collections/blockSource';
import { effectiveTaskDate } from '../lib/tasks/dates';
import type { Activity } from '../lib/home/types';
import { canonicalJson } from '../lib/sync/canonical';
import { mergeDoc } from '../lib/sync/mergeDoc';
import { objectQuickActions, type ObjectQuickActions } from './objectQuickActions';
import { meaningReads, type MeaningReads, type MeaningSearch } from './meaningReads';
import { mentionActions, type MentionActions } from './mentionActions';
import { inboxUndo, type InboxUndo } from './inboxUndo';
import { taskBulkActions, type TaskBulkActions } from './taskBulkActions';
import { paragraph } from '../lib/capture/blocks';
import { isWebLink } from '../lib/webLink';
import { importActions, type ImportActions } from './importActions';
import { versionActions, type VersionActions } from './versionActions';
import { aiChangeActions, type AiChangeActions } from './aiChangeActions';
import type { VersionReason } from '../lib/db/VersionRepo';
import { snapshotDelete, snapshotMerge, undoTag, TAG_UNDO_MS, type TagUndo } from './tagUndo';

/** A dated line and the object it was written in. */
export interface DatedLineItem extends DatedLine {
  objectId: string;
  sourceTitle: string;
}

/** A per-type contextual collection run against the current object ($self-resolved). */
export interface ContextualSection {
  id: string;
  name: string;
  results: AnnotoObject[];
}

export interface WorkspaceState extends ObjectQuickActions, MentionActions, ImportActions, InboxUndo, TaskBulkActions, VersionActions, AiChangeActions, MeaningReads {
  pageTypeId: string;
  objects: AnnotoObject[];
  objectTypes: ObjectType[];
  error: string | null;
  dailyNoteTypeId: string | null;
  tags: Tag[];
  /** object id -> tag names; synchronous map the collections engine needs. Refreshed with `tags`. */
  tagMembership: Map<string, string[]>;
  /** The last tag rename, merge or delete, while it can still be undone. */
  tagUndo: TagUndo | null;
  /** Unified collection definitions (Inbox/Tasks seeds, ported queries `q:<id>`, …). */
  collectionDefs: CollectionDef[];
  searchResults: SearchHit[];
  tasks: TaskItem[];
  /** Lines (not to-dos) carrying a date pill, from every doc — shown on their day. Filled with `tasks`. */
  datedLines: DatedLineItem[];
  /** Habit check-ins as `${day}:${habitId}` keys (lib/habits). */
  habitCheckins: Set<string>;
  /** Doc edit times and links for the Home; null until the Home loads it. */
  activity: Activity | null;
  inboxObjects: AnnotoObject[];
  /** Deleted objects kept on this device (lib/db/TrashRepo), newest first. */
  trash: TrashEntry[];
  /** The last delete, for its Undo; null once undone or when nothing was deleted. */
  lastTrashed: TrashEntry | null;
  /** Incremented on every successful guarded write — consumers can use it as a stable invalidation signal. */
  catalogVersion: number;
  /** The word index is being brought up to date: a search may miss some notes until it is. */
  searchCatchingUp: boolean;
  /**
   * Incremented whenever a store action REPLACES an object's persisted doc out-of-band
   * (i.e. not via the editor's own `saveDoc` keystroke path) — e.g. promoteTodo,
   * captureToToday, inboxLinkTo. The single-doc editor folds this into its remount key
   * so externally-replaced content is never left stale. INVARIANT: any new action that
   * rewrites an object's doc must bump this (call `bumpDocReplaced()`), or an open editor
   * for that object will keep showing pre-replacement content.
   */
  docReplacedVersion: number;
  /** The objects whose doc the last docReplacedVersion bump replaced; null: any (every open editor reloads). */
  docReplacedIds: string[] | null;
  getDoc(objectId: string): Promise<ProseMirrorJSON>;
  getBacklinks(objectId: string): Promise<Backlink[]>;
  /** The objects whose body links to any of these, read on the links' target index (meeting prep). */
  linkSources(targetIds: string[]): Promise<string[]>;
  /** The saved docs of these objects, as stored: never creates one (getDoc can, from a template). */
  storedDocs(objectIds: string[]): Promise<{ objectId: string; doc: ProseMirrorJSON }[]>;
  getIncomingRelations(objectId: string): Promise<IncomingRelation[]>;
  getObjectTags(objectId: string): Promise<Tag[]>;
  getContextualSections(objectId: string): Promise<ContextualSection[]>;
  getTagObjects(tagId: string): Promise<AnnotoObject[]>;
  renameObject(id: string, title: string): Promise<void>;
  addTag(objectId: string, name: string): Promise<void>;
  /** The tag called `name` (any case), created when new; null on failure. For templates, which tag before any object exists. */
  ensureTag(name: string): Promise<Tag | null>;
  removeTag(objectId: string, tagId: string): Promise<void>;
  loadInbox(): Promise<void>;
  captureToInbox(text: string): Promise<void>;
  inboxArchive(objectId: string): Promise<void>;
  inboxAssignType(objectId: string, toTypeId: string): Promise<void>;
  inboxLinkTo(captureId: string, targetId: string): Promise<void>;
  loadTasks(): Promise<void>;
  runSearch(query: string): Promise<void>;
  captureToToday(text: string): Promise<void>;
  /** Launcher capture: an inbox page titled `title` (holding `block` — a whole page when it is a
   *  `doc` — if any), or `block`
   *  appended to today's daily note. Throws on failure — the launcher shows the error. */
  captureBlock(dest: 'inbox' | 'today', title: string, block: ProseMirrorJSON | null): Promise<void>;
  /** Search without touching the palette's `searchResults`. */
  searchHits(query: string): Promise<SearchHit[]>;
  /** The start of each object's text (SearchRepo.heads). */
  noteHeads(ids: readonly string[]): Promise<Map<string, string>>;
  /** Runs the word index's catch-up (lib/db/searchCatchUp.ts), saying so while it lasts. Never throws. */
  catchUpSearch(run: () => Promise<void>): Promise<void>;
  createDatedObject(typeId: string, dateIso: string): Promise<string>;
  /** Find-or-create the daily note for a date (idempotent). Lets the day view render an editor. */
  ensureDaily(dateIso: string): Promise<void>;
  loadTags(): Promise<void>;
  loadHabitCheckins(): Promise<void>;
  /** Versions a sync merge kept aside (lib/db/ConflictRepo). */
  listConflicts(): Promise<SyncConflict[]>;
  /** Done with a kept version; the delete syncs to every device. */
  dismissConflict(id: string): Promise<void>;
  loadActivity(): Promise<void>;
  setHabitCheckin(dayIso: string, habitId: string, done: boolean): Promise<void>;
  /** Store a file for an image / audio block; resolves to its attachment id. Throws on failure (the block shows it). */
  saveAttachment(file: Blob, name: string): Promise<string>;
  loadAttachment(id: string): Promise<Attachment | null>;
  renameTag(tagId: string, name: string): Promise<void>;
  setTagColor(tagId: string, color: string | null): Promise<void>;
  deleteTag(tagId: string): Promise<void>;
  mergeTags(sourceId: string, targetId: string): Promise<void>;
  /** Takes back `tagUndo`; resolves to the id of the tag to show after it (null: nothing to undo, or it failed). */
  undoTagChange(): Promise<string | null>;
  dismissTagUndo(): void;
  loadCollectionDefs(): Promise<void>;
  /** Create a blank collection def (edited in-view via FilterBuilder); returns its id.
   *  Pass an ownerTypeId to make it contextual (owner-scoped, out of the top-level sidebar). */
  createCollectionDef(name?: string, ownerTypeId?: string | null): Promise<string>;
  /** Persist edits to a collection definition (F5 query builder). */
  updateCollectionDef(id: string, patch: Partial<Pick<CollectionDef, 'name' | 'icon' | 'color' | 'source' | 'filter' | 'views'>>): Promise<void>;
  /** Delete a collection def (top-level or owner-scoped); resolves to what it removed, for Undo (null: nothing, or it failed). */
  deleteCollectionDef(id: string): Promise<RemovedCollectionDef | null>;
  /** Puts a deleted def back with its id, so `/` embeds of it show again; false when it failed. */
  restoreCollectionDef(def: RemovedCollectionDef): Promise<boolean>;
  /** Owner-scoped (contextual) collection defs for a given object type. */
  getContextualDefs(typeId: string): Promise<CollectionDef[]>;
  /** Resolve any def by id (incl. owner-scoped, absent from the `collectionDefs` slice). */
  getCollectionDef(id: string): Promise<CollectionDef | null>;

  loadObjects(): Promise<void>;
  loadObjectTypes(): Promise<void>;
  createPage(): Promise<void>;
  /** Create an object of `typeId` (optionally already titled) from a template — undefined = the type's
   *  default, null = blank (lib/editor/template objectFromTemplate); resolves to its id. */
  createObject(typeId: string, title?: string, templateId?: string | null): Promise<string>;
  /** Add the object's body, properties and tags as a new template of its type; resolves to the template's id ('' on failure). */
  saveAsTemplate(objectId: string): Promise<string>;
  createType(input: { name: string; icon?: string | null; color?: string | null }): Promise<string>;
  updateType(id: string, patch: { name?: string; icon?: string | null; color?: string | null; properties?: PropertyDef[] }): Promise<void>;
  deleteType(id: string): Promise<void>;
  setTypeTemplates(id: string, templates: TemplateSet | null): Promise<void>;
  setPropertyValue(objectId: string, defId: string, value: PropertyValue): Promise<void>;
  convertObject(objectId: string, toTypeId: string, mapping: ConversionMapping): Promise<void>;
  /** Moves the object to the Trash (restore with restoreObject). */
  deleteObject(id: string): Promise<void>;
  loadTrash(): Promise<void>;
  /** Brings an object back from the Trash, with its links, tags and attachments. */
  restoreObject(id: string): Promise<RestoreResult>;
  /** Deletes these Trash entries for good; all of them when left out. */
  deleteForGood(ids?: string[]): Promise<void>;
  /** `base`: the doc the editor loaded or last saved. When a sync wrote the doc since, the save is the three-way merge
   *  (mergeDoc); an overlap keeps the stored doc and sets the editor's aside in sync_conflicts. The stored doc goes to the
   *  version history first, then. `keep`: what replaces the doc, so it is kept as a version whatever its age. */
  saveDoc(objectId: string, doc: ProseMirrorJSON, base?: ProseMirrorJSON, keep?: VersionReason): Promise<void>;
  /** saveDoc from outside the editor (MCP): an open editor of the note reloads instead of saving over it. */
  replaceDoc(objectId: string, doc: ProseMirrorJSON, keep?: VersionReason): Promise<void>;
  /** Save the day's note: created on the first real write, deleted when it goes
   *  back to blank — empty daily notes never exist (see isBlankDoc). */
  saveDaily(dateIso: string, doc: ProseMirrorJSON, base?: ProseMirrorJSON): Promise<void>;
  cycleTodo(taskId: string): Promise<void>;
  /** Put a task straight into `state` (board drag between columns). Same paths as cycleTodo. */
  setTaskState(taskId: string, state: TaskState): Promise<void>;
  /** Give each task its day (null takes it off; its time and repeat rule stay): a to-do's date pill, a Task object's date
   *  property. An editor open on the note reloads. Resolves to the changes that put the days back; tasks that are gone,
   *  have no date to set or are on that day already are skipped. */
  setTaskDue(changes: TaskDue[]): Promise<TaskDue[]>;
  /** Files to-dos under a note each, by a link at the end of their line; `off` takes those links back. Resolves to the
   *  ones it did: none when it failed, and not one whose line was changed since. */
  fileTodos(filings: TaskFiling[], off?: boolean): Promise<TaskFiling[]>;
  promoteTodo(taskId: string, toTypeId: string): Promise<void>;
  searchObjects(query: string): Promise<AnnotoObject[]>;
  /** Create a titled object of `typeId` (defaults to Page); resolves to its id. */
  createObjectTitled(title: string, typeId?: string): Promise<string>;
}

export interface WorkspaceStoreOptions {
  /** The web build: an attachment whose body was not pulled is fetched on first open. */
  fetchMissingAttachment?: (id: string) => Promise<Attachment | null>;
  /** This device's sync id: names the device on a doc a save sets aside. Read at each save: the Mac can start sync
   *  without a restart. */
  deviceId?: () => string | undefined;
  /** Search by meaning (the desktop app, once turned on). */
  meaning?: MeaningSearch;
}


export function createWorkspaceStore(repos: Repos, pageTypeId: string, options: WorkspaceStoreOptions = {}) {
  return createStore<WorkspaceState>((set, get) => {
    async function guard(fn: () => Promise<void>) {
      try {
        await fn();
        set((s) => ({ error: null, catalogVersion: s.catalogVersion + 1 }));
      } catch (e) {
        set({ error: e instanceof Error ? e.message : String(e) });
      }
    }
    /** Store an object's property values, re-syncing its relations (every edge, so scalar edits stay correct). */
    async function writeProperties(objectId: string, type: ObjectType | undefined, properties: Record<string, unknown>): Promise<void> {
      await repos.objects.update(objectId, { properties });
      if (type && type.properties.some((d) => d.kind === 'object')) {
        await repos.relations.syncForObject({ sourceObjectId: objectId, edges: extractRelations(type.properties, properties) });
      }
    }
    /** A task's current state; for an object task also the status-label def that carries it (none when a checkbox does). */
    function taskStateOf(taskId: string): { state: TaskState; statusDef?: PropertyDef } | null {
      if (!taskId.startsWith('obj:')) {
        const task = get().tasks.find((t) => t.taskId === taskId);
        return task ? { state: task.state } : null;
      }
      // Object tasks read the live objects/objectTypes arrays — not the tasks index — so
      // surfaces can call this before loadTasks has run.
      const obj = get().objects.find((o) => o.id === taskId.slice('obj:'.length));
      const type = obj ? get().objectTypes.find((t) => t.id === obj.typeId) : undefined;
      if (!obj || !type) return null;
      const state = objectTaskState(obj.properties, type.properties);
      if (state === null) return null;
      const hasCheckbox = type.properties.some((d) => d.kind === 'checkbox');
      return { state, statusDef: hasCheckbox ? undefined : findStatusLabelDef(type.properties) ?? undefined };
    }

    /** Write a task's state: the doc todo, or the object's checkbox / status label (#71). */
    async function applyTaskState(taskId: string, state: TaskState): Promise<void> {
      if (taskId.startsWith('obj:')) {
        const objectId = taskId.slice('obj:'.length);
        const obj = get().objects.find((o) => o.id === objectId);
        const type = obj ? get().objectTypes.find((t) => t.id === obj.typeId) : undefined;
        if (!type) return;
        const checkboxDef = type.properties.find((d) => d.kind === 'checkbox');
        if (checkboxDef) {
          await get().setPropertyValue(objectId, checkboxDef.id, state);
        } else {
          const statusDef = findStatusLabelDef(type.properties);
          const choice = statusDef ? labelChoiceForState(statusDef, state) : null;
          if (!statusDef || choice === null) return;
          await get().setPropertyValue(objectId, statusDef.id, choice);
        }
        await get().loadTasks();
        return;
      }
      const task = get().tasks.find((t) => t.taskId === taskId);
      if (!task) return;
      const doc = await repos.objectDocs.get(task.objectId);
      if (!doc) return;
      await repos.objectDocs.save(task.objectId, setTodoState(doc, taskId, state, todayIso()));
      await Promise.all([reindexObject(task.objectId), get().loadTasks()]);
    }

    // Signal that an object's persisted doc was replaced out-of-band. The single-doc
    // editor folds docReplacedVersion into its remount key, so calling this guarantees
    // an open editor reloads the replaced content instead of showing stale text.
    /** The LinkRepo.activityStamp `activity` was read at. */
    let activityStamp = '';
    function bumpDocReplaced(ids: string[] | null = null) {
      set((s) => ({ docReplacedVersion: s.docReplacedVersion + 1, docReplacedIds: ids }));
    }
    /** What to save for an editor that loaded `base`: its doc while the stored one is still `base`; else the merge
     *  with what a sync wrote meanwhile, and the editor reloads. An overlap keeps the stored doc (as the sync engine
     *  does) and sets the editor's aside. */
    async function mergedForSave(
      objectId: string,
      doc: ProseMirrorJSON,
      base?: ProseMirrorJSON,
    ): Promise<{ doc: ProseMirrorJSON; merged: boolean; reload: boolean }> {
      if (!base) return { doc, merged: false, reload: false };
      const stored = await repos.objectDocs.get(objectId);
      if (!stored || canonicalJson(stored) === canonicalJson(base)) return { doc, merged: false, reload: false };
      const merged = mergeDoc(base, doc, stored);
      if (merged.conflict) await repos.conflicts.keepDoc(objectId, JSON.stringify(doc), options.deviceId?.() ?? UNSYNCED_DEVICE);
      return { doc: merged.doc, merged: true, reload: canonicalJson(merged.doc) !== canonicalJson(doc) };
    }
    /** Offers Undo for a tag change for a few seconds (TagUndoToast shows it while it lasts). */
    function offerTagUndo(undo: TagUndo | null) {
      set({ tagUndo: undo });
      if (undo) setTimeout(() => { if (get().tagUndo === undo) set({ tagUndo: null }); }, TAG_UNDO_MS);
    }
    /** Wikilinks read by their target's title now (wikilinkText): text taken from a doc follows renames. */
    const liveTitles = (): TitleOf => titleLookup(get().objects);
    async function reindexObject(objectId: string, titleOf: TitleOf = liveTitles()) {
      const obj = get().objects.find((o) => o.id === objectId)
        ?? (await repos.objects.findAll()).find((o) => o.id === objectId);
      const doc = await repos.objectDocs.get(objectId);
      await repos.search.indexObject({ objectId, title: obj?.title ?? '', body: doc ? docPlainText(withLiveLabels(doc, titleOf)) : '' });
    }
    /** What a delete leaves to tidy: search, the lists, to-dos, and the attachments no note uses any more. */
    async function afterRemoval(id: string, media: string[] = []) {
      await repos.search.removeObject(id);
      set({ objects: await repos.objects.findAll() });
      void get().loadInbox();
      await get().loadTasks();
      // After the list: reading the notes and freeing the file's pages takes a moment on a large vault.
      await repos.attachments.deleteUnused(media);
    }
    /** A day's note gone back to blank: nothing to keep, so it skips the Trash. */
    async function removeForGood(id: string) {
      const media = await repos.attachments.usedBy(id);
      await repos.objects.delete(id);
      await afterRemoval(id, media);
    }
    async function isReferenced(objectId: string): Promise<boolean> {
      const [links, relations, tags] = await Promise.all([
        repos.links.findBacklinks(objectId),
        repos.relations.findIncoming(objectId),
        repos.tags.tagsForObject(objectId),
      ]);
      return links.length > 0 || relations.length > 0 || tags.length > 0;
    }
    // Find-or-create the daily note for a date WITHOUT navigating. Returns the object.
    /** One creation per day at a time: a second call while the first is in flight waits for it (check-then-act). */
    const dailyInFlight = new Map<string, Promise<AnnotoObject>>();
    function ensureDailyObject(dateIso: string): Promise<AnnotoObject> {
      const running = dailyInFlight.get(dateIso);
      if (running) return running;
      const made = findOrMakeDaily(dateIso).finally(() => dailyInFlight.delete(dateIso));
      dailyInFlight.set(dateIso, made);
      return made;
    }
    async function findOrMakeDaily(dateIso: string): Promise<AnnotoObject> {
      const typeId = get().dailyNoteTypeId;
      if (!typeId) throw new Error('Daily Note type is not available');
      const existing = get().objects.find((o) => o.typeId === typeId && o.title === dateIso);
      if (existing) return existing;
      // The day's fixed id may be in the database already: that daily, pulled by sync but not loaded yet (returned,
      // never made twice), or a daily since converted to another type (the new daily takes a random id).
      const fixedId = dailyObjectId(dateIso);
      const taken = await repos.objects.findById(fixedId);
      if (taken?.typeId === typeId && taken.title === dateIso) {
        set({ objects: await repos.objects.findAll() });
        return taken;
      }
      const obj = await repos.objects.create({ id: taken ? newId() : fixedId, typeId, title: dateIso });
      set({ objects: await repos.objects.findAll() });
      await reindexObject(obj.id);
      return obj;
    }
    return {
      pageTypeId,
      objects: [],
      objectTypes: [],
      error: null,
      dailyNoteTypeId: null,
      tags: [],
      habitCheckins: new Set<string>(),
      activity: null,
      tagMembership: new Map(),
      tagUndo: null,
      collectionDefs: [],
      searchResults: [],
      tasks: [],
      datedLines: [],
      inboxObjects: [],
      trash: [],
      lastTrashed: null,
      catalogVersion: 0,
      searchCatchingUp: false,
      docReplacedVersion: 0,
      docReplacedIds: null,

      loadInbox: () => guard(async () => {
        // Inbox count badge: objects flagged inbox, newest first.
        // Guard: before loadObjectTypes() runs treat as "not loaded yet".
        // Badge and the seeded `inbox` collection VIEW both key off the stored `inbox`
        // flag — single source of truth, so the count can't drift from the view.
        if (get().objectTypes.length === 0) return;
        const results = get().objects.filter((o) => o.inbox);
        set({ inboxObjects: [...results].sort((a, b) => b.createdAt.localeCompare(a.createdAt)) });
      }),

      showInbox: () => get().loadInbox(),

      captureToInbox: (text) => guard(async () => {
        const words = text.trim();
        if (!words) return;
        // A link's page holds it as a link to click, as the launcher's and a dropped one do.
        await get().captureBlock('inbox', words, isWebLink(words) ? paragraph(words, words) : null);
      }),

      inboxArchive: (objectId) => guard(async () => {
        await repos.objects.update(objectId, { inbox: false });
        set({ objects: await repos.objects.findAll() });
        await get().loadInbox();
      }),

      inboxAssignType: (objectId, toTypeId) => guard(async () => {
        const obj = get().objects.find((o) => o.id === objectId);
        const toType = get().objectTypes.find((t) => t.id === toTypeId);
        if (!obj || !toType) return;
        const fromType = get().objectTypes.find((t) => t.id === obj.typeId);
        await get().convertObject(
          objectId,
          toTypeId,
          computeDefaultMapping(fromType?.properties ?? [], toType.properties, obj.properties),
        );
        // convertObject keeps its own failure to itself: without this it would leave the Inbox unconverted.
        const failure = get().error;
        if (failure) throw new Error(failure);
        // Clear the inbox flag after conversion (convertObject does not touch it)
        await repos.objects.update(objectId, { inbox: false });
        set({ objects: await repos.objects.findAll() });
        await get().loadInbox();
      }),

      inboxLinkTo: (captureId, targetId) => guard(async () => {
        const capture = get().objects.find((o) => o.id === captureId);
        if (!capture || captureId === targetId) return;
        // Append a wikilink paragraph to the target doc (reuse exact saveDoc link-derive pattern)
        const doc = (await repos.objectDocs.get(targetId)) ?? emptyDoc();
        const next: ProseMirrorJSON = {
          ...doc,
          content: [
            ...(doc.content ?? []),
            {
              type: 'paragraph',
              content: [
                {
                  type: 'wikilink',
                  attrs: { targetId: captureId, label: capture.title || 'Untitled' },
                },
              ],
            },
          ],
        };
        await repos.objectDocs.save(targetId, next);
        await repos.links.syncForObject(targetId, extractLinkEdges(next));
        await reindexObject(targetId);
        // Doc replaced out-of-band → remount any open editor for the target.
        bumpDocReplaced();
        // Clear the inbox flag from the capture
        await repos.objects.update(captureId, { inbox: false });
        set({ objects: await repos.objects.findAll() });
        await get().loadInbox();
      }),

      loadTasks: () => guard(async () => {
        const docs = await repos.objectDocs.all();
        const objects = get().objects;
        const objectsById = new Map(objects.map((o) => [o.id, o]));
        const objectTypesById = new Map(get().objectTypes.map((t) => [t.id, t]));
        const dailyTypeId = get().dailyNoteTypeId;

        // ── Doc-todos ──────────────────────────────────────────────────────────
        const docTasks = docs.flatMap(({ objectId, doc }) => {
          const sourceObj = objectsById.get(objectId);
          if (!sourceObj) return [];
          // An empty checkbox (e.g. a template's unfilled Focus slot) is not a task.
          const live = withLiveLabels(doc, (id) => objectsById.get(id)?.title);
          // Only a Daily note's to-dos need it: any other note is itself what its to-dos are about.
          const contexts = sourceObj.typeId === dailyTypeId ? todoContexts(live) : null;
          return extractTodos(live).filter((t) => t.text.length > 0).map((t): TaskItem => ({
            taskId: t.taskId,
            objectId,
            text: t.text,
            state: t.state,
            date: effectiveTaskDate(t.date, sourceObj, dailyTypeId),
            repeat: t.repeat,
            time: t.time,
            context: contexts?.get(t.taskId),
            kind: 'todo',
            sourceTitle: sourceObj.title || 'Untitled',
            sourceTypeId: sourceObj.typeId,
          }));
        });

        // ── Object-tasks ───────────────────────────────────────────────────────
        // An object contributes a task row when its type is task-shaped per the
        // single objectTaskState rule (checkbox first, else status label — #71).
        const objectTasks: TaskItem[] = [];
        for (const obj of objects) {
          const type = objectTypesById.get(obj.typeId);
          if (!type) continue;
          const state = objectTaskState(obj.properties, type.properties);
          if (state === null) continue;
          // First date-kind property value (ISO string) or null
          const dateDef = type.properties.find((d) => d.kind === 'date');
          const rawDate = dateDef ? getValue(obj.properties, dateDef.id) : undefined;
          const date =
            rawDate && typeof rawDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
              ? rawDate
              : null;
          objectTasks.push({
            taskId: 'obj:' + obj.id,
            objectId: obj.id,
            text: obj.title || 'Untitled',
            state,
            date,
            kind: 'object',
            sourceTitle: obj.title || 'Untitled',
            sourceTypeId: obj.typeId,
          });
        }

        const datedLines = docs.flatMap(({ objectId, doc }) => {
          const sourceObj = objectsById.get(objectId);
          return sourceObj ? extractDatedLines(doc).map((l) => ({ ...l, objectId, sourceTitle: sourceObj.title || 'Untitled' })) : [];
        });

        set({ tasks: [...docTasks, ...objectTasks], datedLines });
      }),
      showTasks: () => get().loadTasks(),
      showHome: () => get().loadTasks(),

      loadObjects: () =>
        guard(async () => set({ objects: await repos.objects.findAll() })),

      loadObjectTypes: () =>
        guard(async () => {
          const objectTypes = await repos.objectTypes.findAll();
          const daily = objectTypes.find((t) => t.isBuiltin && t.name === 'Daily Note');
          set({ objectTypes, dailyNoteTypeId: daily ? daily.id : null });
        }),

      createObject: (typeId, title, templateId) => {
          let createdId = '';
          return guard(async () => {
            const type = get().objectTypes.find((t) => t.id === typeId);
            const made = objectFromTemplate(type, templateId, title ?? '');
            const obj = await repos.objects.create({ typeId, ...(made.title ? { title: made.title } : {}) });
            createdId = obj.id;
            if (made.properties) await writeProperties(obj.id, type, made.properties);
            if (made.doc) await repos.objectDocs.save(obj.id, made.doc);
            // A template can name a tag deleted since: skip it.
            const known = made.tagIds.length ? new Set((await repos.tags.listAll()).map((t) => t.id)) : new Set<string>();
            for (const tagId of made.tagIds.filter((id) => known.has(id))) await repos.tags.addTag(obj.id, tagId);
            set({ objects: await repos.objects.findAll() });
            await reindexObject(obj.id);
            if (known.size) await get().loadTags();
            void get().loadInbox();
          }).then(() => createdId);
        },

      saveAsTemplate: async (objectId) => {
        let templateId = '';
        await guard(async () => {
          const obj = get().objects.find((o) => o.id === objectId);
          const type = obj ? get().objectTypes.find((t) => t.id === obj.typeId) : undefined;
          if (!obj || !type) throw new Error('This object no longer exists.');
          const [doc, tags] = await Promise.all([get().getDoc(objectId), repos.tags.tagsForObject(objectId)]);
          const template = templateFromObject(obj.title, doc, obj.properties, tags.map((t) => t.id));
          await repos.objectTypes.setTemplates(type.id, addTemplate(type.templates, template));
          set({ objectTypes: await repos.objectTypes.findAll() });
          templateId = template.id;
        });
        return templateId;
      },

      createPage: () => get().createObject(get().pageTypeId).then(() => {}),

      loadTags: () =>
        guard(async () => {
          const [tags, tagMembership] = await Promise.all([
            repos.tags.listAll(),
            repos.tags.allMemberships(),
          ]);
          set({ tags, tagMembership });
        }),

      loadHabitCheckins: () =>
        guard(async () => {
          set({ habitCheckins: new Set(await repos.habits.allCheckins()) });
        }),

      listConflicts: () => repos.conflicts.forObjects(),

      dismissConflict: (id) => guard(() => repos.conflicts.remove(id)),

      loadActivity: () =>
        guard(async () => {
          // Every doc time and every link is a lot on a large workspace: read them only after something changed.
          const stamp = await repos.links.activityStamp();
          if (stamp === activityStamp && get().activity) return;
          const [docUpdatedAt, links] = await Promise.all([repos.objectDocs.updatedAtAll(), repos.links.allEdges()]);
          activityStamp = stamp; // a write since the stamp was read only makes the next load read again
          set({ activity: { docUpdatedAt, links } });
        }),

      saveAttachment: async (file, name) =>
        repos.attachments.create({ name, mime: file.type, size: file.size, data: await blobToBase64(file) }),

      loadAttachment: async (id) => (await repos.attachments.get(id)) ?? (await options.fetchMissingAttachment?.(id)) ?? null,

      setHabitCheckin: (dayIso, habitId, done) =>
        guard(async () => {
          await repos.habits.setCheckin(dayIso, habitId, done);
          set({ habitCheckins: new Set(await repos.habits.allCheckins()) });
        }),

      renameTag: (tagId, name) =>
        guard(async () => {
          const from = get().tags.find((t) => t.id === tagId)?.name;
          // One UPDATE: objects hold the tag by id, so every one of them shows the new name at once.
          await repos.tags.rename(tagId, name);
          offerTagUndo(from === undefined ? null : { kind: 'rename', tagId, from, to: name.trim() });
          await get().loadTags(); // names live in tagMembership values — refresh both
        }),

      setTagColor: (tagId, color) =>
        guard(async () => {
          await repos.tags.setColor(tagId, color);
          set({ tags: await repos.tags.listAll() });
        }),

      deleteTag: (tagId) =>
        guard(async () => {
          const undo = await snapshotDelete(repos, tagId);
          await repos.tags.remove(tagId);
          offerTagUndo(undo);
          await get().loadTags(); // membership rows cascade-deleted — refresh the map
          void get().loadInbox();
        }),

      mergeTags: (sourceId, targetId) =>
        guard(async () => {
          const undo = await snapshotMerge(repos, sourceId, targetId);
          await repos.tags.merge(sourceId, targetId);
          offerTagUndo(undo);
          await get().loadTags(); // merge restructures memberships — refresh the map
          void get().loadInbox();
        }),

      undoTagChange: async () => {
        const undo = get().tagUndo;
        if (!undo) return null;
        set({ tagUndo: null });
        let shown: string | null = null;
        await guard(async () => {
          shown = await undoTag(repos, undo);
          await get().loadTags();
          await get().loadObjectTypes(); // a template can name the tag that came back
          void get().loadInbox();
        });
        return shown;
      },

      dismissTagUndo: () => set({ tagUndo: null }),

      loadCollectionDefs: () =>
        guard(async () => set({ collectionDefs: await repos.collectionDefs.listAll() })),

      createCollectionDef: async (name = 'New collection', ownerTypeId = null) => {
        let id = ''; // '' signals failure (guard caught the error → state.error set)
        await guard(async () => {
          const def = await repos.collectionDefs.create({
            name, icon: null, color: null,
            // A new one of its own starts with no type: its page asks what goes in it (CollectionStart).
            source: { entity: 'object', typeIds: ownerTypeId ? 'any' : [] },
            filter: { id: '', op: 'and', rules: [] },
            views: [{ id: 'v1', name: 'List', surface: 'list' }],
            ownerTypeId, // null → top-level (sidebar); set → contextual (owner-scoped)
          });
          id = def.id;
          // listAll excludes owner-scoped defs, so this is a no-op for contextual ones (intended).
          set({ collectionDefs: await repos.collectionDefs.listAll() });
        });
        return id;
      },

      updateCollectionDef: (id, patch) =>
        guard(async () => {
          await repos.collectionDefs.update(id, patch);
          set({ collectionDefs: await repos.collectionDefs.listAll() });
        }),

      deleteCollectionDef: async (id) => {
        // Tasks and the Inbox are pages of the app: without their def the sidebar's row opens nothing.
        if (isBuiltinCollection(id)) return null;
        let removed: RemovedCollectionDef | null = null;
        await guard(async () => {
          removed = await repos.collectionDefs.delete(id);
          set({ collectionDefs: await repos.collectionDefs.listAll() });
        });
        return removed;
      },

      restoreCollectionDef: async (def) => {
        let ok = false;
        await guard(async () => {
          await repos.collectionDefs.create(def);
          set({ collectionDefs: await repos.collectionDefs.listAll() });
          ok = true;
        });
        return ok;
      },

      getContextualDefs: (typeId) => repos.collectionDefs.listByOwnerType(typeId),

      // Resolve any def by id, incl. owner-scoped ones absent from the `collectionDefs`
      // slice (top-level only). Lets a query embed render a contextual collection.
      getCollectionDef: (id) => repos.collectionDefs.findById(id),

      createDatedObject: (typeId, dateIso) => {
          let createdId = '';
          return guard(async () => {
            const type = get().objectTypes.find((t) => t.id === typeId);
            const dateDef = type?.properties.find((d) => d.kind === 'date');
            const obj = await repos.objects.create({ typeId });
            createdId = obj.id;
            if (dateDef) {
              await repos.objects.update(obj.id, { properties: setValueInMap(null, dateDef.id, dateIso) });
            }
            set({ objects: await repos.objects.findAll() });
            await reindexObject(obj.id);
          }).then(() => createdId);
        },

      ensureDaily: (dateIso) =>
        guard(async () => {
          await ensureDailyObject(dateIso);
        }),

      createType: async (input) => {
        const t = await repos.objectTypes.create(input);
        set({ objectTypes: await repos.objectTypes.findAll() });
        return t.id;
      },

      updateType: (id, patch) =>
        guard(async () => {
          await repos.objectTypes.update(id, patch);
          set({ objectTypes: await repos.objectTypes.findAll() });
        }),

      setTypeTemplates: (id, templates) =>
        guard(async () => {
          await repos.objectTypes.setTemplates(id, templates);
          set({ objectTypes: await repos.objectTypes.findAll() });
        }),

      deleteType: (id) =>
        guard(async () => {
          // delete() throws if the type still has objects, so run it first — it
          // gates the destructive cleanup below. Once the type is gone, remove its
          // owner-scoped (contextual) collection defs so they don't orphan.
          await repos.objectTypes.delete(id);
          await repos.collectionDefs.deleteByOwnerType(id);
          set({
            objectTypes: await repos.objectTypes.findAll(),
            collectionDefs: await repos.collectionDefs.listAll(),
          });
        }),

      setPropertyValue: (objectId, defId, value) =>
        guard(async () => {
          const obj = get().objects.find((o) => o.id === objectId);
          const next = setValueInMap(obj?.properties ?? null, defId, value);
          await writeProperties(objectId, get().objectTypes.find((t) => t.id === obj?.typeId), next);
          await reindexObject(objectId);
          set({ objects: await repos.objects.findAll() });
        }),

      convertObject: (objectId, toTypeId, mapping) =>
        guard(async () => {
          const obj = get().objects.find((o) => o.id === objectId);
          const toType = get().objectTypes.find((t) => t.id === toTypeId);
          if (!obj || !toType || obj.typeId === toTypeId) return;
          const fromType = get().objectTypes.find((t) => t.id === obj.typeId);
          const nextProps = applyConversion(mapping, fromType?.properties ?? [], toType.properties, obj.properties);
          await repos.objects.update(objectId, { typeId: toTypeId, properties: nextProps });
          // Re-sync the relations index against the NEW type (sole-writer invariant from C1b).
          // extractRelations over the new defs yields [] when the new type has no object props,
          // clearing all of this object's relation rows.
          await repos.relations.syncForObject({
            sourceObjectId: objectId,
            edges: extractRelations(toType.properties, nextProps),
          });
          set({ objects: await repos.objects.findAll() });
          await reindexObject(objectId);
        }),

      ...objectQuickActions({ repos, get, set, guard, reindexObject }),
      ...mentionActions({ repos, get, guard, bumpDocReplaced }),
      ...inboxUndo({ repos, get, set, guard, reindexObject, bumpDocReplaced }),
      ...taskBulkActions({ repos, get, set, guard, reindexObject, writeProperties, bumpDocReplaced }),
      ...versionActions({ repos, get, bumpDocReplaced }),
      ...aiChangeActions({ repos, get, set, bumpDocReplaced }),
      ...importActions({ repos, get, set, bumpDocReplaced: () => bumpDocReplaced() }),

      deleteObject: (id) =>
        guard(async () => {
          // Its recordings and images stay with it until it goes for good (TrashRepo).
          const entry = await repos.trash.moveToTrash(id);
          if (!entry) return;
          set({ trash: await repos.trash.list(), lastTrashed: entry });
          await afterRemoval(id);
        }),

      loadTrash: () => guard(async () => { set({ trash: await repos.trash.list() }); }),

      restoreObject: async (id) => {
        let result: RestoreResult = 'missing';
        await guard(async () => {
          result = await repos.trash.restore(id, get().pageTypeId);
          set((s) => ({ lastTrashed: s.lastTrashed?.id === id ? null : s.lastTrashed }));
          if (result !== 'restored') {
            set({ trash: await repos.trash.list() });
            return;
          }
          const objects = await repos.objects.findAll();
          set({ objects, trash: await repos.trash.list() });
          await relinkRestored(repos, id, objects, get().objectTypes);
          await reindexObject(id);
          await get().loadTags();
          await get().loadTasks();
          await get().loadInbox();
          bumpDocReplaced([id]);
        });
        return result;
      },

      deleteForGood: (ids) =>
        guard(async () => {
          await repos.trash.purge(ids ?? get().trash.map((e) => e.id));
          const trash = await repos.trash.list();
          set((s) => ({ trash, lastTrashed: trash.some((e) => e.id === s.lastTrashed?.id) ? s.lastTrashed : null }));
        }),

      // Save to an EXPLICIT object id (the editor binds this at mount) — a debounced
      // save / unmount-flush can land after the user navigated away (e.g. clicking a
      // [[wikilink]]), which would otherwise write one object's body into another
      // object's doc.
      saveDoc: (objectId, typed, base, keep) =>
        guard(async () => {
          if (!objectId) return;
          // Deleting the open object unmounts its editor, which flushes one last save: drop it.
          if (!(await repos.objects.findById(objectId))) return;
          const { doc, merged, reload } = await mergedForSave(objectId, typed, base);
          await repos.objectDocs.save(objectId, doc, keep ?? (merged ? 'merge' : undefined));
          await repos.links.syncForObject(objectId, extractLinkEdges(doc));
          await reindexObject(objectId);
          await get().loadTasks();
          if (reload) bumpDocReplaced([objectId]); // the open editor shows the merged doc
        }),

      replaceDoc: async (objectId, doc, keep) => {
        await get().saveDoc(objectId, doc, undefined, keep);
        bumpDocReplaced();
      },

      saveDaily: (dateIso, doc, base) =>
        guard(async () => {
          const typeId = get().dailyNoteTypeId;
          if (!typeId) return;
          const blank = isBlankDoc(doc, get().objectTypes.find((t) => t.id === typeId)?.templates);
          const existing = get().objects.find((o) => o.typeId === typeId && o.title === dateIso);
          if (!existing) {
            if (blank) return;
            const created = await ensureDailyObject(dateIso);
            await get().saveDoc(created.id, doc, base);
            return;
          }
          // Something still points at the day (a [[link]], a tag, a relation) → keep
          // the object so those don't dangle; only an unreferenced blank note goes.
          if (blank && !(await isReferenced(existing.id))) {
            await removeForGood(existing.id);
            await get().loadTasks();
            return;
          }
          await get().saveDoc(existing.id, doc, base);
        }),

      cycleTodo: (taskId) =>
        guard(async () => {
          const current = taskStateOf(taskId);
          if (!current) return;
          let next = nextTaskState(current.state);
          // A status-label type without a Doing choice goes straight on to Done.
          if (next === 'doing' && current.statusDef && labelChoiceForState(current.statusDef, 'doing') === null) next = 'done';
          await applyTaskState(taskId, next);
        }),

      setTaskState: (taskId, state) => guard(() => applyTaskState(taskId, state)),

      setTaskDue: async (changes) => {
        const back: TaskDue[] = [];
        await guard(async () => {
          const byNote = new Map<string, TaskDue[]>();
          for (const change of changes) {
            const task = get().tasks.find((t) => t.taskId === change.taskId);
            if (!task) continue;
            if (task.kind === 'todo') {
              byNote.set(task.objectId, [...(byNote.get(task.objectId) ?? []), change]);
              continue;
            }
            const type = get().objectTypes.find((t) => t.id === task.sourceTypeId);
            const dateDef = type?.properties.find((d) => d.kind === 'date');
            if (!dateDef || task.date === change.date) continue;
            await get().setPropertyValue(task.objectId, dateDef.id, change.date);
            back.push({ taskId: task.taskId, date: task.date });
          }
          const changed: string[] = [];
          for (const [objectId, dues] of byNote) {
            const stored = await repos.objectDocs.get(objectId);
            if (!stored) continue;
            // The pill's own day, not the daily note's it falls back to: putting it back takes the pill off again.
            const days = new Map(extractTodos(stored).map((t) => [t.taskId, t.date]));
            const known = dues.filter((d) => days.has(d.taskId) && days.get(d.taskId) !== d.date);
            if (known.length === 0) continue;
            await repos.objectDocs.save(objectId, known.reduce((doc, d) => setTodoDue(doc, d.taskId, d.date, undefined, todayIso()), stored));
            back.push(...known.map((d) => ({ taskId: d.taskId, date: days.get(d.taskId) ?? null })));
            await reindexObject(objectId);
            changed.push(objectId);
          }
          await get().loadTasks();
          if (changed.length) bumpDocReplaced(changed);
        });
        return back;
      },

      fileTodos: async (filings, off = false) => {
        const did: TaskFiling[] = [];
        await guard(async () => {
          const titles = liveTitles();
          const byNote = new Map<string, TaskFiling[]>();
          for (const f of filings) {
            const task = get().tasks.find((t) => t.taskId === f.taskId && t.kind === 'todo');
            if (task) byNote.set(task.objectId, [...(byNote.get(task.objectId) ?? []), f]);
          }
          const changed: string[] = [];
          for (const [objectId, list] of byNote) {
            const stored = await repos.objectDocs.get(objectId);
            if (!stored) continue;
            let doc = stored;
            const applied = list.filter((f) => {
              const next = off ? unlinkTodo(doc, f.taskId, f.targetId) : linkTodo(doc, f.taskId, f.targetId, titles(f.targetId) ?? '');
              const isNew = JSON.stringify(next) !== JSON.stringify(doc);
              doc = next;
              return isNew;
            });
            if (applied.length === 0) continue;
            await repos.objectDocs.save(objectId, doc);
            await repos.links.syncForObject(objectId, extractLinkEdges(doc));
            await reindexObject(objectId);
            changed.push(objectId);
            did.push(...applied);
          }
          await get().loadTasks();
          if (changed.length) bumpDocReplaced(changed);
        });
        return did;
      },

      promoteTodo: (taskId, toTypeId) =>
        guard(async () => {
          const task = get().tasks.find((t) => t.taskId === taskId);
          if (!task) return;
          const objectId = task.objectId;
          const doc = (await repos.objectDocs.get(objectId)) ?? emptyDoc();

          // Find the todo in the host doc
          const todos = extractTodos(withLiveLabels(doc, liveTitles()));
          const todo = todos.find((t) => t.taskId === taskId);
          if (!todo) return;

          // Create the new object with the todo's title
          const obj = await repos.objects.create({ typeId: toTypeId, title: todo.text || 'Untitled' });

          // Carry checkbox/label state and date from the todo onto the new object
          const toType = get().objectTypes.find((t) => t.id === toTypeId);
          if (toType) {
            const properties = buildCarriedProperties(todo, toType);
            if (Object.keys(properties).length > 0) {
              await repos.objects.update(obj.id, { properties });
            }
          }

          // Replace the taskItem with an objectEmbed in the doc
          const next = promoteTodoToEmbed(doc, taskId, obj.id);
          if (!next) {
            // The todo vanished between extract and transform — don't leave an
            // orphan object behind.
            await repos.objects.delete(obj.id);
            return;
          }

          // Refresh object list BEFORE saveDoc so the new object is visible when
          // loadTasks runs inside saveDoc (object-task row needs it in the list).
          set({ objects: await repos.objects.findAll() });

          // Persist the updated doc (handles link sync, reindex of host, loadTasks)
          await get().saveDoc(objectId, next);

          // The host doc was rewritten (taskItem → objectEmbed) under the open editor;
          // bump docReplacedVersion so the editor remounts with the embed in place.
          bumpDocReplaced();

          // Reindex the new object (create does not reindex).
          await reindexObject(obj.id);
        }),

      searchObjects: async (query) => {
        try {
          return await repos.objects.searchByTitle(query, 10);
        } catch (e) {
          set({ error: e instanceof Error ? e.message : String(e) });
          return [];
        }
      },

      createObjectTitled: async (title, typeId) => {
        const obj = await repos.objects.create({ typeId: typeId ?? get().pageTypeId, title });
        set({ objects: await repos.objects.findAll() });
        await reindexObject(obj.id);
        return obj.id;
      },

      // ── Read-only getters (no set() calls — pure repo reads) ──────────────────
      // First read of a never-written doc materialises its type's template (saved,
      // so todo ids are stable from the start). See shouldApplyTemplate for when.
      getDoc: async (objectId) => {
        const doc = await repos.objectDocs.get(objectId);
        if (doc) return doc;
        const obj = get().objects.find((o) => o.id === objectId);
        if (!obj) return emptyDoc();
        const isDaily = obj.typeId === get().dailyNoteTypeId;
        if (!shouldApplyTemplate({ hasDoc: false, isDaily, title: obj.title, today: todayIso() })) return emptyDoc();
        const set = get().objectTypes.find((t) => t.id === obj.typeId)?.templates;
        const template = pickTemplate(set, isDaily ? obj.title : null);
        if (!template) return emptyDoc();
        const fresh = instantiateTemplate(template.doc, templateVars(obj.title, isDaily ? obj.title : undefined));
        await repos.objectDocs.save(objectId, fresh);
        await reindexObject(objectId);
        return fresh;
      },
      getBacklinks: (objectId) => repos.links.findBacklinks(objectId),
      linkSources: (targetIds) => repos.links.sourcesOf(targetIds),
      storedDocs: (objectIds) => repos.objectDocs.getMany(objectIds),
      getIncomingRelations: (objectId) => repos.relations.findIncoming(objectId),
      getObjectTags: (objectId) => repos.tags.tagsForObject(objectId),
      getContextualSections: async (objectId) => {
        const st = get();
        const obj = st.objects.find((o) => o.id === objectId);
        if (!obj) return [];
        // Owner-scoped collection_defs, run through the F1 engine with $self bound to this object.
        const defs = await repos.collectionDefs.listByOwnerType(obj.typeId);
        const data: EngineData = { objects: st.objects, blocks: taskItemsToRows(st.tasks), tagsByObject: st.tagMembership };
        const today = todayIso();
        const current = { id: obj.id, title: obj.title };
        return defs.map((def) => ({
          id: def.id,
          name: def.name,
          // Owner-scoped defs are object-source today; narrow defensively (drop any block rows).
          results: runCollection(def.source, resolveSelfTree(def.filter, current), st.objectTypes, data, today)
            .filter((r): r is AnnotoObject => !('entity' in r)),
        }));
      },
      getTagObjects: (tagId) => repos.tags.objectsWithTag(tagId),

      // ── Explicit-id write actions ──────────────────────────────────────────────
      renameObject: (id, title) => guard(async () => {
        if (!id) return;
        await repos.objects.update(id, { title });
        set({ objects: await repos.objects.findAll() });
        const titleOf = liveTitles();
        await reindexObject(id, titleOf);
        // Docs linking here keep their stored labels; their search text shows the new title.
        for (const source of await repos.links.sourcesOf([id])) await reindexObject(source, titleOf);
      }),

      addTag: (objectId, name) => guard(async () => {
        if (!objectId || !name.trim()) return;
        const tag = await repos.tags.findOrCreate(name);
        await repos.tags.addTag(objectId, tag.id);
        await get().loadTags(); // refresh tags + tagMembership map
        void get().loadInbox();
      }),

      ensureTag: async (name) => {
        let tag: Tag | null = null;
        await guard(async () => {
          tag = await repos.tags.findOrCreate(name);
          await get().loadTags();
        });
        return tag;
      },

      removeTag: (objectId, tagId) => guard(async () => {
        if (!objectId) return;
        await repos.tags.removeTag(objectId, tagId);
        await get().loadTags(); // refresh tags + tagMembership map
        void get().loadInbox();
      }),

      runSearch: (query) => guard(async () => set({ searchResults: await repos.search.search(query) })),

      catchUpSearch: async (run) => {
        set({ searchCatchingUp: true });
        try {
          await run();
        } catch (e) {
          // Search answers from the entries there are; the next start goes on.
          console.warn('[annoto] bringing the search index up to date failed; the next start tries again:', e);
        } finally {
          set({ searchCatchingUp: false });
        }
      },

      captureBlock: async (dest, title, block) => {
        if (dest === 'inbox') {
          if (!title.trim()) throw new Error('Nothing to capture');
          const obj = await repos.objects.create({ typeId: get().pageTypeId, title: title.trim(), inbox: true });
          // A whole page (dictation's longer text) or one block (the launcher's).
          if (block) await repos.objectDocs.save(obj.id, block.type === 'doc' ? block : { type: 'doc', content: [block] });
          set({ objects: await repos.objects.findAll() });
          await reindexObject(obj.id);
          await get().loadInbox();
        } else {
          if (!block) throw new Error('Nothing to capture');
          const daily = await ensureDailyObject(todayIso());
          const doc = await get().getDoc(daily.id);
          const next = { ...doc, content: [...(doc.content ?? []), block] };
          await repos.objectDocs.save(daily.id, next);
          // A captured block can link notes (a converted ask links its person and project).
          await repos.links.syncForObject(daily.id, extractLinkEdges(next));
          await reindexObject(daily.id);
          bumpDocReplaced();
        }
        set((s) => ({ catalogVersion: s.catalogVersion + 1 }));
      },

      searchHits: (query) => repos.search.search(query),
      noteHeads: (ids) => repos.search.heads(ids),
      ...meaningReads({ repos, get, meaning: options.meaning }),

      captureToToday: (text) =>
        guard(async () => {
          const daily = await ensureDailyObject(todayIso());
          const doc = await get().getDoc(daily.id); // a brand-new note starts from its template
          const next: ProseMirrorJSON = {
            ...doc,
            content: [...(doc.content ?? []), { type: 'paragraph', content: [{ type: 'text', text }] }],
          };
          await repos.objectDocs.save(daily.id, next);
          await reindexObject(daily.id);
          // Daily doc appended out-of-band → remount its editor if open.
          bumpDocReplaced();
        }),
    };
  });
}

export type WorkspaceStore = ReturnType<typeof createWorkspaceStore>;

export function useWorkspace<T>(store: WorkspaceStore, selector: (s: WorkspaceState) => T): T {
  return useStore(store, selector);
}
