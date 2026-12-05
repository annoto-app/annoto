// Undo for a tag rename or merge (#11): what each change needs to be taken back, and taking it back.
import type { Repos } from '../lib/db/index';
import type { Tag } from '../types/domain';

/** How long a tag rename or merge can be undone. */
export const TAG_UNDO_MS = 8000;

export type TagUndo =
  | { kind: 'rename'; tagId: string; from: string; to: string }
  /** `sourceObjects` had the source tag; `targetObjects` had the target before the merge. */
  | { kind: 'merge'; source: Tag; target: Tag; sourceObjects: string[]; targetObjects: string[] };

/** Read before a merge: the source as it is, and which objects had each tag. */
export async function snapshotMerge(repos: Repos, sourceId: string, targetId: string): Promise<TagUndo | null> {
  const tags = await repos.tags.listAll();
  const source = tags.find((t) => t.id === sourceId);
  const target = tags.find((t) => t.id === targetId);
  if (!source || !target) return null;
  const [sourceObjects, targetObjects] = await Promise.all([
    repos.tags.objectsWithTag(sourceId),
    repos.tags.objectsWithTag(targetId),
  ]);
  return { kind: 'merge', source, target, sourceObjects: sourceObjects.map((o) => o.id), targetObjects: targetObjects.map((o) => o.id) };
}

/**
 * Takes the change back; resolves to the id of the tag to show after it. A merged-away tag comes back under a new
 * id: its row was deleted, and a new row never meets a sync tombstone of the old one.
 */
export async function undoTag(repos: Repos, undo: TagUndo): Promise<string> {
  if (undo.kind === 'rename') {
    await repos.tags.rename(undo.tagId, undo.from);
    return undo.tagId;
  }
  const restored = await repos.tags.findOrCreate(undo.source.name);
  if (undo.source.color) await repos.tags.setColor(restored.id, undo.source.color);
  const hadTarget = new Set(undo.targetObjects);
  const alive = new Set((await repos.objects.titles(undo.sourceObjects)).keys()); // objects deleted since are skipped
  for (const id of undo.sourceObjects) {
    if (!alive.has(id)) continue;
    await repos.tags.addTag(id, restored.id);
    if (!hadTarget.has(id)) await repos.tags.removeTag(id, undo.target.id);
  }
  return restored.id;
}
