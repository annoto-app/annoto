import type { ImportPlan } from './plan';
import { actions, filePaths, type DuplicateMode } from './importRun';

/** What an import would do with the person's choice for notes already in Annoto: the numbers the preview shows. */
export interface ImportPreview {
  /** New objects, daily notes included. */
  notes: number;
  /** Of them, new daily notes. */
  days: number;
  /** Daily notes added to the end of a day: one already in Annoto, or one an earlier file of the folder makes. */
  addedToDays: number;
  /** Notes already in Annoto (whatever happens to them). */
  duplicates: number;
  files: number;
  /** Types the import makes. */
  newTypes: string[];
  /** Properties it adds, to new types and existing ones. */
  newProperties: number;
}

export function previewOf(plan: ImportPlan, mode: DuplicateMode): ImportPreview {
  const steps = actions(plan, mode, new Set());
  const written = plan.notes.filter((_, i) => steps[i].kind !== 'skip');
  const created = plan.notes.filter((_, i) => steps[i].kind === 'create');
  const used = new Set(created.flatMap((n) => Object.keys(n.properties)));
  const types = [...new Set(created.map((n) => n.type))].map((key) => plan.types.get(key)!);
  const files = new Set(written.flatMap((n) => filePaths(n.doc)));
  return {
    notes: created.length,
    days: created.filter((n) => n.daily).length,
    addedToDays: written.length - created.length,
    duplicates: plan.notes.filter((n) => n.duplicateOf).length,
    files: files.size,
    newTypes: types.filter((t) => !t.existingId).map((t) => t.name),
    newProperties: types.reduce((sum, t) => sum + t.properties.slice(t.known).filter((d) => used.has(d.id)).length, 0),
  };
}
