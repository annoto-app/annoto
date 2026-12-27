// Markdown import (lib/import): the workspace an import plans against, and the run that writes it.
// Kept out of useWorkspaceStore.ts, which spreads it in; it reaches the store through `get`/`set`.
import type { Repos } from '../lib/db/index';
import type { AnnotoObject, ObjectType } from '../types/domain';
import type { ImportPlan, ImportSource, ImportWorkspace } from '../lib/import/plan';
import { runImport, type DuplicateMode, type ImportProgress, type ImportSummary } from '../lib/import/importRun';

export interface ImportActions {
  /** An import is writing its notes: it goes on when Settings is left, so the line under the logo says it. */
  importing: boolean;
  /** What is already in the workspace, for planImport. */
  importWorkspace(): ImportWorkspace;
  /** Writes an import plan, then shows what it made (also what a failed or cancelled run made). */
  importNotes(
    plan: ImportPlan, source: Pick<ImportSource, 'readFile'>, mode: DuplicateMode,
    opts?: { onProgress?: (p: ImportProgress) => void; signal?: AbortSignal },
  ): Promise<ImportSummary>;
}

interface StoreSlice {
  importing: boolean;
  pageTypeId: string;
  dailyNoteTypeId: string | null;
  objects: AnnotoObject[];
  objectTypes: ObjectType[];
  catalogVersion: number;
  loadTags(): Promise<void>;
  loadTasks(): Promise<void>;
  loadInbox(): Promise<void>;
}

interface Deps {
  repos: Repos;
  get: () => StoreSlice;
  set: (fn: (s: StoreSlice) => Partial<StoreSlice>) => void;
  /** Open editors reload: a day the import added text to may be showing. */
  bumpDocReplaced: () => void;
}

export function importActions({ repos, get, set, bumpDocReplaced }: Deps): ImportActions {
  return {
    importing: false,

    importWorkspace: () => {
      const s = get();
      return { objects: s.objects, types: s.objectTypes, pageTypeId: s.pageTypeId, dailyNoteTypeId: s.dailyNoteTypeId };
    },

    importNotes: async (plan, source, mode, opts) => {
      set(() => ({ importing: true }));
      try {
        return await runImport(repos, plan, source, mode, opts);
      } finally {
        set(() => ({ importing: false }));
        const [objects, objectTypes] = await Promise.all([repos.objects.findAll(), repos.objectTypes.findAll()]);
        set((s) => ({ objects, objectTypes, catalogVersion: s.catalogVersion + 1 }));
        bumpDocReplaced();
        await Promise.all([get().loadTags(), get().loadTasks(), get().loadInbox()]);
      }
    },
  };
}
