import { useMemo, useState, type CSSProperties, type ReactElement } from 'react';
import { SearchX } from 'lucide-react';
import type { ViewTarget } from '../../lib/nav/target';
import type { ViewDef } from '../../lib/collections/types';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useNav } from '../../stores/NavContext';
import { sortRows } from '../../lib/collections/engine';
import { propRegistry } from '../../lib/collections/registry';
import { nextSort, type SortLevel } from '../../lib/collections/columnSort';
import { todayIso } from '../../lib/date/day';
import { pluralLabel } from '../../lib/objectLabel';
import { titleHolds } from '../../lib/titleHolds';
import { asTypeColor } from '../../lib/typeColor';
import { resolveTypeIcon } from '../../lib/icons/typeIcon';
import { DsIcon } from '../../lib/icons/DsIcon';
import { Plus } from '../../lib/icons/ui';
import { TableSurface } from '../collection/surfaces/TableSurface';
import { buildRowLookups } from '../collection/surfaces/rowLookups';
import { useCreateObject } from '../search/useCreateObject';
import { ViewShell } from '../shell/ViewShell';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { Input } from '../ui/Input';
import { MoreMenu } from '../ui/MoreMenu';
import { ListMotion } from '../ui/ListMotion';

/** Properties shown beside the title: more would leave each a few letters wide. */
const MAX_PROPS = 4;
/** Rows drawn at once; "Show more" adds as many. */
const PAGE = 200;
const NEWEST: SortLevel[] = [{ prop: 'updated', dir: 'desc' }];

/** Every object of a type in one table: find one by its title, sort by a column, make a new one. */
export function TypeView({ target }: { target: Extract<ViewTarget, { kind: 'type' }> }): ReactElement {
  const objects = useWorkspaceSelector((s) => s.objects);
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const cycleTodo = useWorkspaceSelector((s) => s.cycleTodo);
  const createCollectionDef = useWorkspaceSelector((s) => s.createCollectionDef);
  const updateCollectionDef = useWorkspaceSelector((s) => s.updateCollectionDef);
  const { openTarget } = useNav();
  const { create } = useCreateObject();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState(NEWEST);
  const [limit, setLimit] = useState(PAGE);
  const today = todayIso();

  const type = objectTypes.find((t) => t.id === target.typeId);
  const lookups = useMemo(() => buildRowLookups(objectTypes, objects, today), [objectTypes, objects, today]);
  const reg = useMemo(() => propRegistry({ entity: 'object', typeIds: [target.typeId] }, objectTypes), [target.typeId, objectTypes]);
  const own = useMemo(() => objects.filter((o) => o.typeId === target.typeId && !o.inbox), [objects, target.typeId]);
  const rows = useMemo(() => sortRows(own.filter((o) => titleHolds(o.title, query)), sort, reg), [own, query, sort, reg]);

  if (!type) {
    return <ViewShell label="Type" title="Not found"><EmptyState size="page" icon={<SearchX />} title="Type not found" hint="It may have been deleted." /></ViewShell>;
  }

  const plural = pluralLabel(type.name);
  const color = asTypeColor(type.color);
  const view: ViewDef = { id: 'type', name: 'Table', surface: 'table', cols: ['title', ...type.properties.slice(0, MAX_PROPS).map((p) => p.id), 'updated'] };
  const make = (title = '') => void create(type.id, title, 'replace');

  /** The same list as a collection, to filter, group and show as a board or a gallery. */
  const saveAsCollection = async () => {
    const id = await createCollectionDef(plural);
    if (!id) return; // the store reports the failure
    await updateCollectionDef(id, { icon: type.icon, color: type.color, source: { entity: 'object', typeIds: [type.id] }, views: [{ ...view, id: 'v-table', sort }] });
    openTarget({ kind: 'collection', collectionId: id });
  };

  const crumb = (
    <span className="app-crumb-tag" style={color ? ({ '--_s': `var(--type-${color}-solid)`, '--_b': `var(--type-${color}-soft)` } as CSSProperties) : undefined}>
      {resolveTypeIcon(type.icon)} {plural}
    </span>
  );
  const actions = (
    <>
      <Button size="sm" leadingIcon={<Plus size={14} />} onClick={() => make()}>New {type.name}</Button>
      <MoreMenu items={[
        { id: 'edit', label: 'Edit type', icon: <DsIcon name="Settings" />, onSelect: () => openTarget({ kind: 'settings', section: 'types', typeId: type.id }) },
        { id: 'collection', label: 'Save as collection', icon: <DsIcon name="Grid" />, onSelect: () => void saveAsCollection() },
      ]} />
    </>
  );

  return (
    <ViewShell label={plural} crumb={<>{crumb}<span className="app-count">{own.length}</span></>} actions={actions}>
      {own.length === 0 ? (
        <EmptyState size="page" icon={resolveTypeIcon(type.icon)} title={`No ${plural.toLowerCase()} yet`}
          hint={type.properties.length ? `Each one has ${type.properties.slice(0, MAX_PROPS).map((p) => p.name).filter(Boolean).join(', ')}.` : undefined}
          action={<Button variant="secondary" size="sm" leadingIcon={<Plus size={14} />} onClick={() => make()}>New {type.name}</Button>} />
      ) : (
        <>
          <div className="type-bar">
            <Input size="sm" role="searchbox" aria-label={`Find in ${plural}`} placeholder={`Find in ${plural.toLowerCase()}…`} value={query}
              leadingIcon={<DsIcon name="Search" />} onChange={(e) => { setQuery(e.target.value); setLimit(PAGE); }}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && query) { e.preventDefault(); setQuery(''); }
                if (e.key === 'Enter' && rows.length > 0) openTarget({ kind: 'object', objectId: rows[0].id });
              }} />
          </div>
          {rows.length === 0 ? (
            <EmptyState size="page" icon={<SearchX />} title={`No ${plural.toLowerCase()} match “${query.trim()}”`}
              action={<Button variant="secondary" size="sm" leadingIcon={<Plus size={14} />} onClick={() => make(query.trim())}>New {type.name} “{query.trim()}”</Button>} />
          ) : (
            <>
            {/* By the sort alone: what one types above filters the rows with every key. */}
            <ListMotion order={JSON.stringify(sort)} />
            <TableSurface rows={rows.slice(0, limit)} view={view} lookups={lookups} today={today} ctx={{
              onNavigate: (row) => openTarget({ kind: 'object', objectId: row.id }),
              onToggle: (row) => void cycleTodo('obj:' + row.id),
              sort,
              onSort: (prop) => setSort((s) => nextSort(s, prop, NEWEST)),
            }} />
            </>
          )}
          {rows.length > limit && (
            <Button className="type-more" variant="ghost" size="sm" onClick={() => setLimit((n) => n + PAGE)}>Show {Math.min(PAGE, rows.length - limit)} more of {rows.length}</Button>
          )}
        </>
      )}
    </ViewShell>
  );
}
