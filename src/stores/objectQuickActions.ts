// The object's quick actions (#28, #29): star/unstar, reorder favorites, duplicate.
// Kept out of useWorkspaceStore.ts, which spreads them in; they reach the store through `get`/`set`.
import type { Repos } from '../lib/db/index';
import type { AnnotoObject, ObjectType, ProseMirrorJSON } from '../types/domain';
import { appendPosition, favoritesOf, planMove, type FavoriteWrite } from '../lib/favorites/favorites';
import { dedupeTodoIds, extractTodos } from '../lib/editor/doc';
import { extractLinkEdges } from '../lib/editor/wikilink';
import { extractRelations } from '../lib/types/objectRelations';

export interface ObjectQuickActions {
  /** Stars or unstars an object (the sidebar's Favorites). */
  toggleFavorite(id: string): Promise<void>;
  /** Moves a favorite to `toIndex` in the Favorites list. */
  moveFavorite(id: string, toIndex: number): Promise<void>;
  /** Copies an object (type, title, properties, tags, body) into a new one: resolves to its id, '' when it could not. */
  duplicateObject(id: string): Promise<string>;
}

interface StoreSlice {
  objects: AnnotoObject[];
  objectTypes: ObjectType[];
  loadTags(): Promise<void>;
  loadTasks(): Promise<void>;
}

interface Deps {
  repos: Repos;
  get: () => StoreSlice;
  set: (fn: (s: StoreSlice) => Partial<StoreSlice>) => void;
  /** The store's error guard: failures land in `error` instead of throwing. */
  guard: (fn: () => Promise<void>) => Promise<void>;
  reindexObject: (id: string) => Promise<void>;
}

/** The copy's to-dos get new ids: a task id belongs to one to-do in the whole workspace. */
function withFreshTodoIds(doc: ProseMirrorJSON): ProseMirrorJSON {
  return dedupeTodoIds(doc, new Set(extractTodos(doc).map((t) => t.taskId))) ?? doc;
}

const copyTitle = (title: string): string => (title ? `${title} (copy)` : '');

export function objectQuickActions({ repos, get, set, guard, reindexObject }: Deps): ObjectQuickActions {
  async function reloadObjects(): Promise<void> {
    const objects = await repos.objects.findAll();
    set(() => ({ objects }));
  }

  /** Shows the new order at once (a drag must not snap back while the rows are written), then saves it. */
  async function applyFavorites(writes: FavoriteWrite[]): Promise<void> {
    if (!writes.length) return;
    const next = new Map(writes.map((w) => [w.id, w.position]));
    set((s) => ({ objects: s.objects.map((o) => (next.has(o.id) ? { ...o, favoritePosition: next.get(o.id) } : o)) }));
    try {
      for (const w of writes) await repos.objects.setFavoritePosition(w.id, w.position);
    } finally {
      await reloadObjects(); // what the database holds, also when a write failed
    }
  }

  return {
    toggleFavorite: (id) =>
      guard(async () => {
        const obj = get().objects.find((o) => o.id === id);
        if (!obj) return;
        if (obj.favoritePosition != null) {
          await repos.objects.setFavoritePosition(id, null);
          await reloadObjects();
          return;
        }
        await applyFavorites([{ id, position: appendPosition(favoritesOf(get().objects)) }]);
      }),

    moveFavorite: (id, toIndex) => guard(() => applyFavorites(planMove(favoritesOf(get().objects), id, toIndex))),

    duplicateObject: (id) => {
      let createdId = '';
      return guard(async () => {
        const source = await repos.objects.findById(id);
        if (!source) return;
        const copy = await repos.objects.create({ typeId: source.typeId, title: copyTitle(source.title) });
        createdId = copy.id;
        if (source.properties) await repos.objects.update(copy.id, { properties: source.properties });
        const type = get().objectTypes.find((t) => t.id === source.typeId);
        if (source.properties && type?.properties.some((d) => d.kind === 'object')) {
          await repos.relations.syncForObject({ sourceObjectId: copy.id, edges: extractRelations(type.properties, source.properties) });
        }
        for (const tag of await repos.tags.tagsForObject(id)) await repos.tags.addTag(copy.id, tag.id);
        const doc = await repos.objectDocs.get(id);
        if (doc) {
          const body = withFreshTodoIds(doc);
          await repos.objectDocs.save(copy.id, body);
          await repos.links.syncForObject(copy.id, extractLinkEdges(body));
        }
        await reloadObjects();
        await reindexObject(copy.id);
        await Promise.all([get().loadTags(), get().loadTasks()]);
      }).then(() => createdId);
    },
  };
}
