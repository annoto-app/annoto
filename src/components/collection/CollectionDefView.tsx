import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useIsPhone } from '../../hooks/usePhone';
import { useMoveDate } from '../tasks/useMoveDate';
import { Rows3, SearchX } from 'lucide-react';
import { List, Table, Columns3, CalendarDays, Clock, LayoutGrid, Filter, ArrowUpDown, Plus, Inbox, MoreHorizontal, Trash2 } from '../../lib/icons/ui';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useNav } from '../../stores/NavContext';
import { ViewShell } from '../shell/ViewShell';
import { Tabs } from '../ui/Tabs';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { MoreMenu } from '../ui/MoreMenu';
import { QPopButton } from './QPopButton';
import { SortBody, GroupBody } from './QueryControls';
import { CollectionSettings } from './CollectionSettings';
import { useDeleteCollection } from './useDeleteCollection';
import { ViewOptions } from './ViewOptions';
import { CollectionStart } from './CollectionStart';
import { FilterBuilder } from './builder/FilterBuilder';
import { ReadChips } from './builder/ReadChips';
import { CollectionSurface } from './surfaces/CollectionSurface';
import type { SurfaceCtx } from './surfaces/surfaceTypes';
import { buildRowLookups, isBlockRow } from './surfaces/rowLookups';
import { toDisplayRow } from './surfaces/rowDisplay';
import { DsIcon } from '../../lib/icons/DsIcon';
import { isUnset, runCollection, sortRows } from '../../lib/collections/engine';
import { groupTree } from '../../lib/collections/grouping';
import { nextSort } from '../../lib/collections/columnSort';
import { propRegistry } from '../../lib/collections/registry';
import { freshId, isGroup } from '../../lib/collections/treeOps';
import { taskItemsToRows } from '../../lib/collections/blockSource';
import { asTypeColor } from '../../lib/typeColor';
import { resolveTypeIcon } from '../../lib/icons/typeIcon';
import { todayIso } from '../../lib/date/day';
import { TASKS_ID, isBuiltinCollection } from '../../lib/collections/collectionSeeds';
import { AddTodo } from '../tasks/AddTodo';
import { TodayClear } from '../tasks/TodayClear';
import { TasksByTopic } from '../tasks/TasksByTopic';
import { todayTaskCount } from '../../lib/tasks/count';
import { TaskSelection } from '../tasks/TaskSelection';
import { useLeavingTasks } from '../task-row/useLeavingTasks';
import type { CollectionDef, EngineData, Group, Row, Surface, ViewDef } from '../../lib/collections/types';
import { ListMotion } from '../ui/ListMotion';
import { Rolling } from '../ui/Rolling';

const ALL_SURFACES: Surface[] = ['list', 'table', 'board', 'agenda', 'timeline', 'gallery'];
const SURFACE_META: Record<Surface, { label: string; icon: ReactNode }> = {
  list: { label: 'List', icon: <List size={14} /> },
  table: { label: 'Table', icon: <Table size={14} /> },
  board: { label: 'Board', icon: <Columns3 size={14} /> },
  agenda: { label: 'Agenda', icon: <CalendarDays size={14} /> },
  timeline: { label: 'Timeline', icon: <Clock size={14} /> },
  gallery: { label: 'Gallery', icon: <LayoutGrid size={14} /> },
};
const GROUPABLE: Surface[] = ['list', 'table'];        // engine groupTree → GroupSections
const GROUP_CONTROL: Surface[] = ['list', 'table', 'board']; // surfaces that expose the Group control

/** Count the leaf rules in a filter tree (for the Filter badge / empty-state branch). */
function countRules(g: Group): number {
  return g.rules.reduce((n, c) => n + (isGroup(c) ? countRules(c) : 1), 0);
}

export interface CollectionDefViewProps {
  /** The collection definition to render. F6 supplies this from the route/target. */
  def: CollectionDef;
}

/**
 * F5 — the one view that renders any collection: runs the F1 engine over store
 * data, dispatches to the F3 surfaces, and hosts the F4 builder in the query bar.
 * Source, filter, and per-view sort/group are all persisted on edit.
 */
export function CollectionDefView({ def }: CollectionDefViewProps): React.ReactElement {
  const objects = useWorkspaceSelector((s) => s.objects);
  const types = useWorkspaceSelector((s) => s.objectTypes);
  const tasks = useWorkspaceSelector((s) => s.tasks);
  const tagMembership = useWorkspaceSelector((s) => s.tagMembership);
  const cycleTodo = useWorkspaceSelector((s) => s.cycleTodo);
  const setTaskState = useWorkspaceSelector((s) => s.setTaskState);
  const updateCollectionDef = useWorkspaceSelector((s) => s.updateCollectionDef);
  const deleteCollectionDef = useDeleteCollection();
  const { openTarget, leave } = useNav();

  // Editable query state — initialised from the def, reset when navigating to a
  // DIFFERENT collection (guarded on def.id so a structurally-equal re-supply
  // never clobbers live edits). Sort/group live inside each ViewDef.
  const phone = useIsPhone();
  const [name, setName] = useState(def.name);
  const [icon, setIcon] = useState(def.icon ?? '');
  const [color, setColor] = useState(def.color ?? '');
  const [source, setSource] = useState(def.source);
  const [tree, setTree] = useState(def.filter);
  const [views, setViews] = useState(def.views);
  const [viewId, setViewId] = useState(def.views[0]?.id ?? '');
  const [filterOpen, setFilterOpen] = useState(false);
  // A collection just made: its name to type over, and what goes in it to pick.
  const [starting, setStarting] = useState(() => isUnset(def.source));
  const nameField = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional form reset on def change
    setName(def.name);
    setIcon(def.icon ?? '');
    setColor(def.color ?? '');
    setSource(def.source);
    setTree(def.filter);
    setViews(def.views);
    setViewId(def.views[0]?.id ?? '');
    setFilterOpen(false);
    setStarting(isUnset(def.source));
    if (isUnset(def.source)) {
      nameField.current?.focus();
      nameField.current?.select();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [def.id]);

  const today = todayIso();
  const reg = useMemo(() => propRegistry(source, types), [source, types]);
  const data: EngineData = useMemo(
    () => ({ objects, blocks: taskItemsToRows(tasks), tagsByObject: tagMembership }),
    [objects, tasks, tagMembership],
  );

  const view = views.find((v) => v.id === viewId) ?? views[0];
  const surface = view?.surface ?? 'list';
  const group = view?.group ?? [];
  const sort = view?.sort ?? [];

  const rows = useMemo(
    () => sortRows(runCollection(source, tree, types, data, today), sort, reg),
    [source, tree, types, data, today, sort, reg],
  );
  const grouped = group.length > 0 && GROUPABLE.includes(surface);
  const groupResult = useMemo(
    () => (grouped ? groupTree(rows, group, reg, source.entity, data) : null),
    [grouped, rows, group, reg, source.entity, data],
  );

  const lookups = useMemo(() => buildRowLookups(types, objects, today), [types, objects, today]);

  const isTasks = def.id === TASKS_ID;
  const builtin = isBuiltinCollection(def.id);
  const [added, setAdded] = useState<string | null>(null);
  const agenda = surface === 'agenda';
  const moveDate = useMoveDate();
  const taskIdOf = (row: Row) => (isBlockRow(row) ? row.id : 'obj:' + row.id);
  // Keyed on the row's id, as the surfaces are.
  const { leaving, tick, hold } = useLeavingTasks((rowId) => {
    const row = rows.find((r) => r.id === rowId);
    if (row) void cycleTodo(taskIdOf(row));
  });
  const ctx: SurfaceCtx = {
    onNavigate: (row) => openTarget({ kind: 'object', objectId: isBlockRow(row) ? row.objectId : row.id }),
    // Only the agenda moves a done row away (to Done), so only there does it leave.
    onToggle: (row) => (agenda ? tick(row.id) : void cycleTodo(taskIdOf(row))),
    onMove: (row, state) => void setTaskState(taskIdOf(row), state),
    moveDate: moveDate.forRow,
    leaving: agenda ? leaving : undefined,
    added,
    sort,
    onSort: (prop) => patchView({ sort: nextSort(sort, prop) }),
    editable: true,
  };

  // What puts a row where it is: its place in the list, and what its bucket or column goes by.
  const order = rows.map((r) => {
    const { state, due } = toDisplayRow(r, lookups);
    return [r.id, state, due, leaving.has(r.id)].join(':');
  }).join();

  // ── editing handlers (persist any collection field) ──────────────────────────
  const persist = (patch: Partial<Omit<CollectionDef, 'id'>>) =>
    void updateCollectionDef(def.id, patch);

  const onName = () => { const v = name.trim(); if (v && v !== def.name) persist({ name: v }); };
  const onIcon = (v: string) => { setIcon(v); persist({ icon: v.trim() || null }); };
  const onColor = (v: string) => { setColor(v); persist({ color: v || null }); };

  const onSource = (s: typeof source) => {
    setSource(s);
    // Switching entity (objects ↔ todo blocks) invalidates the property universe,
    // so reset the filter rather than leave rules referencing dropped props.
    if (s.entity !== source.entity) {
      const empty: Group = { id: 'g', op: 'and', rules: [] };
      setTree(empty);
      persist({ source: s, filter: empty });
    } else {
      persist({ source: s });
    }
  };
  const onFilter = (updater: (t: typeof tree) => typeof tree) =>
    setTree((prev) => {
      const next = updater(prev); // functional form — never reads a stale `tree` closure
      persist({ filter: next });  // fire-and-forget idempotent write
      return next;
    });

  // Per-view patch (sort/group persist into the active ViewDef).
  const patchView = (patch: Partial<ViewDef>) => {
    if (!view) return;
    const next = views.map((v) => (v.id === view.id ? { ...v, ...patch } : v));
    setViews(next);
    persist({ views: next });
  };

  const addView = (kind: Surface) => {
    // A board needs a grouping prop: blocks → state (To do/Doing/Done); objects →
    // the first label property (e.g. Status), else Type.
    const boardDefault =
      source.entity === 'block'
        ? 'state'
        : Object.keys(reg).find((k) => reg[k].kind === 'label' && k !== 'type') ?? 'type';
    const { label } = SURFACE_META[kind];
    const same = views.filter((v) => v.surface === kind).length;
    const nv: ViewDef = {
      id: freshId(),
      name: same ? `${label} ${same + 1}` : label,
      surface: kind,
      ...(kind === 'board' ? { group: [boardDefault] } : {}),
    };
    const next = [...views, nv];
    setViews(next);
    setViewId(nv.id);
    persist({ views: next });
  };

  const commitViews = (next: ViewDef[]) => { setViews(next); persist({ views: next }); };
  const renameView = (newName: string) =>
    commitViews(views.map((v) => (v.id === view?.id ? { ...v, name: newName } : v)));
  const moveView = (dir: -1 | 1) => {
    const i = views.findIndex((v) => v.id === view?.id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= views.length) return;
    const next = [...views];
    [next[i], next[j]] = [next[j], next[i]];
    commitViews(next);
  };
  const deleteView = () => {
    if (views.length <= 1 || !view) return;
    const next = views.filter((v) => v.id !== view.id);
    setViewId(next[0]?.id ?? '');
    commitViews(next);
  };
  const deleteCollection = () => {
    // Def gone → this route is dead; leave it so we don't render a stale collection. Undo comes back here.
    void deleteCollectionDef(def.id, (id) => openTarget({ kind: 'collection', collectionId: id }));
    leave();
  };

  const ruleCount = countRules(tree);
  const viewIndex = views.findIndex((v) => v.id === view?.id);

  // Resolve a group bucket key to a human label: Type id → name, relation/object id → title.
  const groupLabel = (prop: string, key: string): string => {
    if (key === '—') return 'None';
    const m = reg[prop];
    if (m?.optionLabels?.[key]) return m.optionLabels[key];
    if (m && (m.kind === 'relation' || m.kind === 'object')) {
      return objects.find((o) => o.id === key)?.title || key;
    }
    return key;
  };

  // ── chrome ───────────────────────────────────────────────────────────────────
  const tc = asTypeColor(color); // narrow free string to a known hue (junk → undefined)
  const tint = tc
    ? ({ '--_s': `var(--type-${tc}-solid)`, '--_b': `var(--type-${tc}-soft)` } as CSSProperties)
    : undefined;
  // Tasks counts today's, as its row in the sidebar does; each group below has its own count.
  const count = isTasks ? todayTaskCount(tasks, today) : rows.length;
  const howMany = count > 0 && <span className="app-count"><Rolling value={count} /></span>;
  const crumb = builtin ? (
    // The same title the Inbox has.
    <>
      <span className="app-crumb-cur">{def.name}</span>
      {howMany}
    </>
  ) : (
    <span className="app-crumb-tag" style={tint}>
      {resolveTypeIcon(icon || null)} Collection
    </span>
  );
  const shownRows = isTasks ? rows.map((row) => toDisplayRow(row, lookups)) : [];
  // The rows still animating out count as left: the line comes once the list is still.
  const dueNow = shownRows.filter((d) => d.due === today && (!d.done || leaving.has(d.id))).length;
  const doneToday = shownRows.filter((d) => d.done && d.due === today).length;
  const titleNode = builtin ? undefined : (
    <>
      <input
        ref={nameField}
        className="cv-name"
        aria-label="Collection name"
        // Hug the text so the count sits next to the name (WebKit has no field-sizing).
        size={Math.max(name.length, 6)}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={onName}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          e.currentTarget.blur();
          // Named: on to what goes in it. (The Enter that got here must not press the chip.)
          if (starting) { e.preventDefault(); root.current?.querySelector<HTMLElement>('.cv-chip')?.focus(); }
        }}
      />
      <span className="app-count">{rows.length}</span>
    </>
  );
  const viewTabs = (
    <Tabs
      variant={phone ? 'segmented' : 'line'}
      value={view?.id}
      onChange={setViewId}
      tabs={views.map((v) => ({ id: v.id, label: v.name, icon: phone ? undefined : SURFACE_META[v.surface].icon }))}
    />
  );
  const viewMenus = (
    <>
      <MoreMenu label="Add view" icon={<Plus size={15} />}
        items={ALL_SURFACES.map((s) => ({ id: s, label: SURFACE_META[s].label, icon: SURFACE_META[s].icon, onSelect: () => addView(s) }))} />
      <QPopButton iconOnly align="end" label={builtin ? 'View options' : 'Collection options'} icon={<MoreHorizontal size={15} />} width={248}>
        {(close) => (
          <div className="cv-menu">
            {!builtin && (
              <>
                <h4 className="cv-menu__h">Appearance</h4>
                <CollectionSettings icon={icon} color={color} onIcon={onIcon} onColor={onColor} />
              </>
            )}
            {view && (
              <>
                {!builtin && <div className="cv-menu__sep" role="separator" />}
                <h4 className="cv-menu__h">This view</h4>
                <ViewOptions
                  name={view.name}
                  index={viewIndex}
                  total={views.length}
                  onRename={renameView}
                  onMove={moveView}
                  onDelete={deleteView}
                  close={close}
                />
              </>
            )}
            {!builtin && (
              <>
                <div className="cv-menu__sep" role="separator" />
                <Button
                  variant="ghost"
                  size="sm"
                  leadingIcon={<Trash2 size={14} />}
                  onClick={() => { deleteCollection(); close(); }}
                  className="cv-menu__del"
                >
                  Delete collection
                </Button>
              </>
            )}
          </div>
        )}
      </QPopButton>
    </>
  );

  const start = (starting || isUnset(source)) && (
    <CollectionStart source={source} types={types} onSource={onSource} onDone={() => {
      setStarting(false);
      // Done leaves with the step: the focus goes on to the open view.
      root.current?.closest('.app-view')?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
    }} />
  );
  if (isUnset(source)) {
    return <ViewShell label="Collection" heading={titleNode} name={name} crumb={crumb} title={titleNode}><div className="cv" ref={root}>{null}{start}</div></ViewShell>; // null: the step keeps its place, and its focus, once a source is chosen
  }

  return (
    <ViewShell label={isTasks ? 'Tasks' : 'Collection'} heading={titleNode ?? <>{def.name}{howMany}</>} name={name} crumb={crumb} title={titleNode} actions={phone ? viewMenus : <div className="cv-tabs">{viewTabs}{viewMenus}</div>}>
      <div className="cv" ref={root}>
        {phone ? <div className="cv-tabs">{viewTabs}</div> : null}
        {start}
        {isTasks && <AddTodo onAdded={setAdded} />}
        {/* To-dos in rows (a board has its own drag). Only the agenda moves a done row away, so only there do they leave. */}
        {source.entity === 'block' && surface !== 'board' && <TaskSelection root={root} onDone={agenda ? hold : undefined} />}
        {/* The agenda is in the Inbox's column; a board and a table take the whole width under the field. */}
        <div className={isTasks && agenda ? 'tasks-list' : 'cv-body'}>
        <div className="kit-query-bar">
          <div className="q-toolbtns">
            <QPopButton
              label="Filter"
              icon={<Filter size={14} />}
              badge={ruleCount}
              width={380}
              open={filterOpen}
              onOpenChange={setFilterOpen}
            >
              {() => (
                <div className="qb-pop-pad">
                  <FilterBuilder
                    source={source}
                    filter={tree}
                    objectTypes={types}
                    onSource={onSource}
                    onFilter={onFilter}
                  />
                </div>
              )}
            </QPopButton>
            <QPopButton label="Sort" icon={<ArrowUpDown size={14} />} badge={sort.length} width={260}>
              {() => <SortBody reg={reg} sort={sort} onSort={(s) => patchView({ sort: s })} />}
            </QPopButton>
            {GROUP_CONTROL.includes(surface) && (
              <QPopButton label="Group" icon={<Rows3 size={14} />} badge={group.length}>
                {(close) => (
                  <GroupBody reg={reg} group={group} onGroup={(g) => patchView({ group: g })} close={close} />
                )}
              </QPopButton>
            )}
          </div>

          {/* ponytail: rule-line is a read-only summary that re-opens the Filter popover —
              no free-text NL parser (the engine has none; the kit's qParseNL is a stub).
              Nothing filtered or grouped → nothing to summarise, so no line at all. */}
          {(ruleCount > 0 || group.length > 0) && (
            <button type="button" className="kit-query-rule q-rl" onClick={() => setFilterOpen(true)}>
              <span className="q-rl__t">
                {ruleCount > 0 && <ReadChips node={tree} reg={reg} />}
                {ruleCount > 0 && group.length > 0 && ' · '}
                {group.length > 0 && (
                  <>{ruleCount > 0 ? 'grouped' : 'Grouped'} by <b>{group.map((g) => reg[g]?.label ?? g).join(' › ')}</b></>
                )}
              </span>
            </button>
          )}
        </div>

        {isTasks && agenda && rows.length > 0 && <TodayClear left={dueNow} done={doneToday} />}
        {rows.length === 0 ? (
          ruleCount > 0 ? (
            <EmptyState size="page" icon={<SearchX />} title="No items match this filter" action={
              <Button variant="secondary" size="sm" onClick={() => onFilter(() => ({ id: 'g', op: 'and', rules: [] }))}>
                Clear filters
              </Button>
            } />
          ) : isTasks ? (
            <EmptyState size="page" icon={<DsIcon name="CheckSq" />} title="No to-dos yet" hint="Add one above, or type [ ] at the start of a line in any note. They all gather here." />
          ) : (
            <EmptyState size="page" icon={<Inbox />} title="This collection is empty" hint="Objects that match its rules show here." />
          )
        ) : (
          view && (
            <>
            {/* Keyed on the view and its filter: another view is another page, and a filter changes with every key typed. */}
            <ListMotion key={`${view.id}|${JSON.stringify(tree)}`} order={order} />
            {isTasks && agenda ? <TasksByTopic rows={rows} view={view} ctx={ctx} lookups={lookups} today={today} /> : <CollectionSurface
              rows={rows}
              view={view}
              ctx={ctx}
              lookups={lookups}
              today={today}
              group={groupResult}
              groupLabel={groupLabel}
            />}
            </>
          )
        )}
        </div>
      </div>
    </ViewShell>
  );
}
