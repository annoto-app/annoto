import type { Repos } from './index';
import type { AnnotoObject, ObjectType } from '../../types/domain';
import { extractLinkEdges } from '../editor/wikilink';
import { extractRelations } from '../types/objectRelations';

/** The links and relations a delete took with it: the restored object's own, and those of the notes and properties
 *  that still name it. Rebuilt from the docs and properties, the indexes' only source. */
export async function relinkRestored(repos: Repos, id: string, objects: AnnotoObject[], types: ObjectType[]): Promise<void> {
  const own = await repos.objectDocs.get(id);
  if (own) await repos.links.syncForObject(id, extractLinkEdges(own));
  for (const { objectId, doc } of await repos.objectDocs.mentioning(id)) {
    await repos.links.syncForObject(objectId, extractLinkEdges(doc));
  }
  const exists = new Set(objects.map((o) => o.id));
  for (const o of objects) {
    const type = types.find((t) => t.id === o.typeId);
    const pointsHere = o.id === id || (!!o.properties && JSON.stringify(o.properties).includes(id));
    if (!type || !pointsHere) continue;
    // A property may still name another deleted object: its row would break the relation's foreign key.
    const edges = extractRelations(type.properties, o.properties).filter((e) => exists.has(e.targetId));
    await repos.relations.syncForObject({ sourceObjectId: o.id, edges });
  }
}
