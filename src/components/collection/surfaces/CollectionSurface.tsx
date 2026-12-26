import type { ReactElement } from 'react';
import type { GroupNodeResult } from '../../../lib/collections/grouping';
import type { SurfaceProps } from './surfaceTypes';
import type { Surface } from '../../../lib/collections/types';
import { ListSurface } from './ListSurface';
import { SurfaceEmpty } from './SurfaceBits';
import { TableSurface } from './TableSurface';
import { BoardSurface } from './BoardSurface';
import { AgendaSurface } from './AgendaSurface';
import { TimelineSurface } from './TimelineSurface';
import { GallerySurface } from './GallerySurface';

// ── Surface registry ──────────────────────────────────────────────────────────

const SURFACE_REGISTRY: Record<Surface, (props: SurfaceProps) => ReactElement> = {
  list: ListSurface,
  table: TableSurface,
  board: BoardSurface,
  agenda: AgendaSurface,
  timeline: TimelineSurface,
  gallery: GallerySurface,
};

// Surfaces that support grouped rendering (leaf rows rendered per-section).
const GROUPED_SURFACES: Surface[] = ['list', 'table'];

// ── Recursive group renderer ──────────────────────────────────────────────────

type GroupLabel = (prop: string, key: string) => string;

interface GroupSectionProps {
  nodes: GroupNodeResult[];
  leafProps: SurfaceProps;   // view/ctx/lookups/today — rows are overridden per-leaf
  LeafSurface: (props: SurfaceProps) => ReactElement;
  groupLabel: GroupLabel;
}

function GroupSections({ nodes, leafProps, LeafSurface, groupLabel }: GroupSectionProps): ReactElement {
  return (
    <>
      {nodes.map((node) => (
        <section key={`${node.prop}:${node.key}`} className="app-group" data-move={`group-${node.prop}:${node.key}`}>
          <header className="app-group__h">
            <span className="app-group__key">{groupLabel(node.prop, node.key)}</span>
            <span className="app-count">{node.count}</span>
          </header>
          {node.rows !== null ? (
            <LeafSurface {...leafProps} rows={node.rows} />
          ) : node.children !== null ? (
            <GroupSections
              nodes={node.children}
              leafProps={leafProps}
              LeafSurface={LeafSurface}
              groupLabel={groupLabel}
            />
          ) : null}
        </section>
      ))}
    </>
  );
}

// ── CollectionSurface — the single dispatcher F5 renders ─────────────────────

export interface CollectionSurfaceProps extends SurfaceProps {
  group?: GroupNodeResult[] | null;
  /** Resolve a group bucket key to a human label (type id → name, relation id → title). */
  groupLabel?: GroupLabel;
}

export function CollectionSurface(props: CollectionSurfaceProps): ReactElement {
  const { rows, view, ctx, lookups, today, group, groupLabel = (_p, k) => k } = props;

  // Empty state
  if (rows.length === 0) {
    return <SurfaceEmpty />;
  }

  const Component = SURFACE_REGISTRY[view.surface] ?? ListSurface;
  const leafProps: SurfaceProps = { rows, view, ctx, lookups, today };

  // Grouped rendering only for list/table surfaces
  if (group && group.length > 0 && GROUPED_SURFACES.includes(view.surface)) {
    return (
      <GroupSections nodes={group} leafProps={leafProps} LeafSurface={Component} groupLabel={groupLabel} />
    );
  }

  return <Component {...leafProps} />;
}
