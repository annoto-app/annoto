import { useMemo, type ReactElement } from 'react';
import { useMoveDate } from '../tasks/useMoveDate';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { CollectionSurface } from './surfaces/CollectionSurface';
import { buildRowLookups, isBlockRow } from './surfaces/rowLookups';
import type { SurfaceCtx } from './surfaces/surfaceTypes';
import { runCollection, sortRows } from '../../lib/collections/engine';
import { groupTree } from '../../lib/collections/grouping';
import { propRegistry } from '../../lib/collections/registry';
import { taskItemsToRows } from '../../lib/collections/blockSource';
import { resolveSelfTree } from '../../lib/collections/selfFilter';
import { todayIso } from '../../lib/date/day';
import type { CollectionDef, EngineData, Surface, ViewDef } from '../../lib/collections/types';

const GROUPABLE: Surface[] = ['list', 'table'];
// Stable empty fallbacks — inlining `?? []` would make new array literals each
// render and re-run the engine memos needlessly (mirror defs have no sort/group).
const EMPTY_SORT: NonNullable<ViewDef['sort']> = [];
const EMPTY_GROUP: string[] = [];

export interface CollectionEmbedProps {
  def: CollectionDef;
  /** Host object for `$self` resolution (the object whose document holds the embed); null → no binding. */
  current: { id: string; title: string } | null;
  onNavigate: (objectId: string) => void;
}

/**
 * Live render of a collection definition's first view, run live against the
 * store via the F1 engine (so it never goes stale after the def is edited). `$self`
 * binds to the host object. Used by the in-document query/collection embed.
 */
export function CollectionEmbed({ def, current, onNavigate }: CollectionEmbedProps): ReactElement | null {
  const objects = useWorkspaceSelector((s) => s.objects);
  const types = useWorkspaceSelector((s) => s.objectTypes);
  const tasks = useWorkspaceSelector((s) => s.tasks);
  const tagMembership = useWorkspaceSelector((s) => s.tagMembership);
  const cycleTodo = useWorkspaceSelector((s) => s.cycleTodo);

  const today = todayIso();
  const reg = useMemo(() => propRegistry(def.source, types), [def.source, types]);
  const data: EngineData = useMemo(
    () => ({ objects, blocks: taskItemsToRows(tasks), tagsByObject: tagMembership }),
    [objects, tasks, tagMembership],
  );

  const view = def.views[0];
  const sort = view?.sort ?? EMPTY_SORT;
  const group = view?.group ?? EMPTY_GROUP;
  const filter = useMemo(() => resolveSelfTree(def.filter, current), [def.filter, current]);

  const rows = useMemo(
    () => sortRows(runCollection(def.source, filter, types, data, today), sort, reg),
    [def.source, filter, types, data, today, sort, reg],
  );
  const grouped = group.length > 0 && view && GROUPABLE.includes(view.surface);
  const groupResult = useMemo(
    () => (grouped ? groupTree(rows, group, reg, def.source.entity, data) : null),
    [grouped, rows, group, reg, def.source.entity, data],
  );

  const lookups = useMemo(() => buildRowLookups(types, objects, today), [types, objects, today]);

  const { forRow } = useMoveDate();
  const ctx: SurfaceCtx = {
    onNavigate: (row) => onNavigate(isBlockRow(row) ? row.objectId : row.id),
    onToggle: (row) => void cycleTodo(isBlockRow(row) ? row.id : 'obj:' + row.id),
    moveDate: forRow,
    editable: true,
  };

  if (!view) return null;
  return <CollectionSurface rows={rows} view={view} ctx={ctx} lookups={lookups} today={today} group={groupResult} />;
}
