import type { AnnotoObject, ObjectType, Tag } from '../../types/domain';
import type { CollectionDef } from '../collections/types';
import type { ViewTarget } from './target';
import { objectLabel, pluralLabel } from '../objectLabel';
import { weekTitle } from '../review/week';

export interface TabLabelLookups {
  objects: AnnotoObject[];
  objectTypes: ObjectType[];
  tags: Tag[];
  collectionDefs: CollectionDef[];
}

/** Human label for a tab, resolving names from the catalog. Pure. */
export function tabLabel(t: ViewTarget, l: TabLabelLookups): string {
  switch (t.kind) {
    case 'home': return 'Home';
    case 'tasks': return 'Tasks';
    case 'inbox': return 'Inbox';
    case 'trash': return 'Trash';
    case 'calendar': return 'Calendar';
    case 'settings': return 'Settings';
    case 'day': return objectLabel(t.date);
    case 'week': return weekTitle(t.start).week;
    case 'object': return objectLabel(l.objects.find((o) => o.id === t.objectId)?.title);
    case 'tag': return l.tags.find((x) => x.id === t.tagId)?.name ?? 'Tag';
    case 'type': return pluralLabel(l.objectTypes.find((x) => x.id === t.typeId)?.name ?? 'Object');
    case 'collection': return l.collectionDefs.find((d) => d.id === t.collectionId)?.name ?? 'Collection';
    default: { const _exhaustive: never = t; void _exhaustive; return 'Untitled'; }
  }
}
