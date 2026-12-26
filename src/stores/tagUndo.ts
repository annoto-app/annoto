// Undo for a tag rename, merge or delete: what each change needs to be taken back, and taking it back.
import type { Repos } from '../lib/db/index';
import type { Tag } from '../types/domain';

/** How long a tag rename, merge or delete can be undone. */
export const TAG_UNDO_MS = 8000;

export type TagUndo =
  | { kind: 'rename'; tagId: string; from: string; to: string }
  /** `sourceObjects` had the source tag; `targetObjects` had the target before the merge. */
  | { kind: 'merge'; source: Tag; target: Tag; sourceObjects: string[]; targetObjects: string[] }
  | { kind: 'delete'; tag: Tag; objects: string[] };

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

/** Read before a delete: the tag as it is, and which objects have it. */
export async function snapshotDelete(repos: Repos, tagId: string): Promise<TagUndo | null> {
  const tag = (await repos.tags.listAll()).find((t) => t.id === tagId);
  if (!tag) return null;
  return { kind: 'delete', tag, objects: (await repos.tags.objectsWithTag(tagId)).map((o) => o.id) };
}

/**
 * Puts a tag that was removed back on `objects` (those deleted since are skipped) and in the templates that add it.
 * It comes back under a new id: its row was deleted, and a new row never meets a sync tombstone of the old one.
 */
async function bringBack(repos: Repos, tag: Tag, objects: string[]): Promise<{ id: string; objects: string[] }> {
  const { id } = await repos.tags.findOrCreate(tag.name);
  if (tag.color) await repos.tags.setColor(id, tag.color);
  const alive = new Set((await repos.objects.titles(objects)).keys());
  const back = objects.filter((o) => alive.has(o));
  for (const o of back) await repos.tags.addTag(o, id);
  for (const type of await repos.objectTypes.findAll()) {
    if (!type.templates?.templates.some((t) => t.tagIds?.includes(tag.id))) continue;
    await repos.objectTypes.setTemplates(type.id, {
      ...type.templates,
      templates: type.templates.templates.map((t) => (t.tagIds ? { ...t, tagIds: t.tagIds.map((x) => (x === tag.id ? id : x)) } : t)),
    });
  }
  return { id, objects: back };
}

/** Takes the change back; resolves to the id of the tag to show after it. */
export async function undoTag(repos: Repos, undo: TagUndo): Promise<string> {
  if (undo.kind === 'rename') {
    await repos.tags.rename(undo.tagId, undo.from);
    return undo.tagId;
  }
  if (undo.kind === 'delete') return (await bringBack(repos, undo.tag, undo.objects)).id;
  const source = await bringBack(repos, undo.source, undo.sourceObjects);
  const hadTarget = new Set(undo.targetObjects);
  for (const id of source.objects.filter((o) => !hadTarget.has(o))) await repos.tags.removeTag(id, undo.target.id);
  return source.id;
}
