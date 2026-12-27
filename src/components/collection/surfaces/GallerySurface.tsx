import { useId, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import { Card } from '../../ui/Card';
import { toDisplayRow } from './rowDisplay';
import { SurfaceDue, SurfaceEmpty } from './SurfaceBits';
import { useCardPreviews } from './cardPreviews';
import { useOptionalWorkspaceStore } from '../../../stores/WorkspaceContext';
import type { RowLookups, SurfaceProps } from './surfaceTypes';
import type { Row, ViewDef } from '../../../lib/collections/types';
import { objectLabel } from '../../../lib/objectLabel';

// ── GallerySurface ────────────────────────────────────────────────────────────

const META_LINES = 2;
const NOT_META = new Set(['title', 'type', 'due']);

/** The first filled properties worth a line on a card: the view's columns when it has them,
 *  else the row's own type properties, in order. */
function cardMeta(row: Row, view: ViewDef, lookups: RowLookups): { label: string; text: string }[] {
  const props = view.cols?.filter((c) => !NOT_META.has(c)) ?? lookups.rowProps?.(row) ?? [];
  return props
    .map((p) => ({ label: lookups.colLabel?.(p) ?? p, text: lookups.text?.(row, p) ?? '' }))
    .filter((m) => m.text !== '')
    .slice(0, META_LINES);
}

type GridProps = SurfaceProps & { previewOf?: (row: Row) => ReactNode };

/** A grid whose covers show what is in each card; outside a workspace they keep the type's icon. */
function LiveGallery(props: SurfaceProps): ReactElement {
  return <Grid {...props} previewOf={useCardPreviews(props.rows, props.today)} />;
}

export function GallerySurface(props: SurfaceProps): ReactElement {
  return useOptionalWorkspaceStore() ? <LiveGallery {...props} /> : <Grid {...props} />;
}

function Grid({ rows, view, ctx, lookups, today, previewOf }: GridProps): ReactElement {
  const coverId = useId();
  if (rows.length === 0) {
    return <SurfaceEmpty />;
  }

  return (
    <div className="app-gallery">
      {rows.map((row) => {
        const d = toDisplayRow(row, lookups);

        // Cover: type-soft background + type-solid icon via CSS custom properties
        const coverStyle: CSSProperties = d.color
          ? ({
              '--_cover': `var(--type-${d.color}-soft)`,
              '--_icon': `var(--type-${d.color}-solid)`,
            } as CSSProperties)
          : {};

        const preview = previewOf?.(row);

        return (
          <Card
            key={row.id}
            data-move={row.id}
            interactive
            padding="none"
            className="app-gcard"
          >
            {/* The whole card opens the row. A button of its own, as the date on it is one too. */}
            <button type="button" className="app-gcard__open" aria-label={objectLabel(d.title)} aria-describedby={preview ? `${coverId}-${row.id}` : undefined} onClick={() => ctx.onNavigate?.(row)} />
            <span id={`${coverId}-${row.id}`} className={preview ? 'app-gcard__cover app-gcard__cover--in' : 'app-gcard__cover'} style={coverStyle} aria-hidden="true">
              {preview || d.icon}
            </span>
            <span className="app-gcard__body">
              <span className="app-gcard__title">{objectLabel(d.title)}</span>
              {cardMeta(row, view, lookups).map((m) => (
                <span key={m.label} className="app-gcard__meta">
                  <span className="app-gcard__k">{m.label}</span>{m.text}
                </span>
              ))}
              <SurfaceDue row={row} d={d} ctx={ctx} today={today} />
            </span>
          </Card>
        );
      })}
    </div>
  );
}
