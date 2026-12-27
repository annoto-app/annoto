// What AI clients change in the notes (lib/db/AiChangeRepo.ts): noting each write, listing them, taking one back. Kept
// out of useWorkspaceStore.ts, which spreads it in.
import type { Repos } from '../lib/db/index';
import type { AiAction, AiChange, NoteState } from '../lib/db/AiChangeRepo';
import type { AnnotoObject, ProseMirrorJSON } from '../types/domain';
import type { VersionReason } from '../lib/db/VersionRepo';
import type { PropertyValue } from '../lib/types/propertyValues';
import { emptyDoc } from '../lib/editor/content';
import { docSchema, fromEditorDoc, toEditorDoc } from '../lib/editor/unknownContent';
import { canonicalJson } from '../lib/sync/canonical';
import { mergeDoc } from '../lib/sync/mergeDoc';

/** 'overlap': the person edited the very lines the AI wrote, so nothing was changed; 'gone': the note is no longer
 *  there, or the change is no longer kept. */
export type AiUndoResult = 'undone' | 'overlap' | 'gone';

export interface AiWrite {
  client: string | null;
  action: AiAction;
  objectId: string;
  /** The to-do's words, for the to-do actions. */
  detail?: string | null;
  /** The note before the write; null when the write made it. */
  before: NoteState | null;
  /** The note's text after the write, when it is not saved yet (an open editor took the blocks). */
  doc?: ProseMirrorJSON;
}

export interface AiChangeActions {
  /** The last change an AI client made since Annoto started, for the notice on the page it changed. */
  lastAiChange: AiChange | null;
  /** Grows with each change and each undo: lists of them read again. */
  aiChangesVersion: number;
  /** The note as it stands, to hand to noteAiWrite after a write; null when there is no such note. */
  noteState(objectId: string): Promise<NoteState | null>;
  /** Lists a write an AI client made. A write that left the note as it was is not listed. */
  noteAiWrite(write: AiWrite): Promise<void>;
  /** Newest first. */
  listAiChanges(): Promise<AiChange[]>;
  /** Takes one change back and keeps what was typed since: the note's text by a three-way merge, its title and each
   *  property where it still is as the AI left it. A page the AI made goes to the Trash. */
  undoAiChange(id: number): Promise<AiUndoResult>;
}

interface StoreSlice {
  objects: AnnotoObject[];
  dailyNoteTypeId: string | null;
  error: string | null;
  aiChangesVersion: number;
  saveDoc(objectId: string, doc: ProseMirrorJSON, base?: ProseMirrorJSON, keep?: VersionReason): Promise<void>;
  saveDaily(dateIso: string, doc: ProseMirrorJSON, base?: ProseMirrorJSON): Promise<void>;
  renameObject(id: string, title: string): Promise<void>;
  setPropertyValue(objectId: string, defId: string, value: PropertyValue): Promise<void>;
  deleteObject(id: string): Promise<void>;
}

interface Deps {
  repos: Repos;
  get: () => StoreSlice;
  set: (partial: Partial<Pick<AiChangeActions, 'lastAiChange' | 'aiChangesVersion'>>) => void;
  /** Reloads an open editor of these objects onto their new doc. */
  bumpDocReplaced: (ids: string[]) => void;
}

/** `doc` with every attribute the editor gives it. An AI's blocks leave most out and the editor's first save adds them,
 *  so only in this shape is a block nobody touched still the same block. */
function editorShape(doc: ProseMirrorJSON | null): ProseMirrorJSON {
  const known = doc?.content?.length ? doc : emptyDoc();
  try {
    return fromEditorDoc(docSchema().nodeFromJSON(toEditorDoc(known)).toJSON() as ProseMirrorJSON);
  } catch {
    return known;
  }
}

const same = (a: unknown, b: unknown): boolean => canonicalJson(a ?? null) === canonicalJson(b ?? null);

export function aiChangeActions({ repos, get, set, bumpDocReplaced }: Deps): AiChangeActions {
  const find = (id: string) => get().objects.find((o) => o.id === id);
  const bump = () => set({ aiChangesVersion: get().aiChangesVersion + 1 });

  async function noteState(objectId: string): Promise<NoteState | null> {
    const o = find(objectId);
    return o ? { title: o.title, properties: o.properties ?? {}, doc: await repos.objectDocs.get(objectId) } : null;
  }

  /** The text without the change; null when the person edited the same lines. */
  function withoutChange(before: NoteState, after: NoteState, now: ProseMirrorJSON | null): ProseMirrorJSON | null {
    const merged = mergeDoc(editorShape(after.doc), editorShape(now), editorShape(before.doc));
    return merged.conflict ? null : merged.doc;
  }

  /** Runs a store write and turns the error it reports into a throw: an undo that failed is never "undone". */
  async function must(write: Promise<unknown>): Promise<void> {
    await write;
    const { error } = get();
    if (error) throw new Error(error);
  }

  return {
    lastAiChange: null,
    aiChangesVersion: 0,
    noteState,

    async noteAiWrite({ client, action, objectId, detail = null, before, doc }) {
      const state = await noteState(objectId);
      if (!state) return;
      const after = doc ? { ...state, doc } : state;
      if (before && same(before, after)) return;
      try {
        set({ lastAiChange: await repos.aiChanges.add({ client, action, objectId, title: after.title, detail, before, after }) });
        bump();
      } catch (e) {
        // The note is written: told it failed, the client would write it twice. Its version history still has the note.
        console.warn('[annoto] a change by an AI client could not be listed:', e);
      }
    },

    listAiChanges: () => repos.aiChanges.list(),

    async undoAiChange(id) {
      const change = await repos.aiChanges.get(id);
      const note = change && find(change.objectId);
      if (!change || !note) return 'gone';
      if (change.undoneAt) return 'undone';
      const { before, after } = change;
      if (!before) {
        await must(get().deleteObject(note.id));
      } else {
        const now = await repos.objectDocs.get(note.id);
        const textChanged = !same(before.doc, after.doc);
        const doc = textChanged ? withoutChange(before, after, now) : null;
        if (textChanged && !doc) return 'overlap';
        if (doc) {
          // `now` as the base: what a sync or an open editor saved in the meantime is merged in, not written over.
          await must(get().saveDoc(note.id, doc, now ?? undefined, 'restore'));
          bumpDocReplaced([note.id]);
          // A day left blank goes, as it does when its last line is deleted by hand. Undone already, so a failure here
          // only leaves an empty day.
          if (note.typeId === get().dailyNoteTypeId && same(await repos.objectDocs.get(note.id), doc)) await get().saveDaily(note.title, doc, doc);
        }
        if (before.title !== after.title && note.title === after.title) await must(get().renameObject(note.id, before.title));
        for (const key of new Set([...Object.keys(before.properties), ...Object.keys(after.properties)])) {
          if (same(before.properties[key], after.properties[key]) || !same(find(note.id)?.properties?.[key], after.properties[key])) continue;
          await must(get().setPropertyValue(note.id, key, (before.properties[key] ?? null) as PropertyValue));
        }
      }
      await repos.aiChanges.markUndone(id);
      bump();
      return 'undone';
    },
  };
}
