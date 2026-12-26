import type { CSSProperties, ReactElement } from 'react';
import { Card } from '../../ui/Card';
import { toDisplayRow } from './rowDisplay';
import { DueBadge, SurfaceEmpty } from './SurfaceBits';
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

export function GallerySurface({ rows, view, ctx, lookups, today }: SurfaceProps): ReactElement {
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

        return (
          <Card
            key={row.id}
            data-move={row.id}
            as="button"
            type="button"
            interactive
            padding="none"
            className="app-gcard"
            onClick={() => ctx.onNavigate?.(row)}
            aria-label={objectLabel(d.title)}
          >
            <span className="app-gcard__cover" style={coverStyle} aria-hidden="true">
              {d.icon ?? null}
            </span>
            <span className="app-gcard__body">
              <span className="app-gcard__title">{objectLabel(d.title)}</span>
              {cardMeta(row, view, lookups).map((m) => (
                <span key={m.label} className="app-gcard__meta">
                  <span className="app-gcard__k">{m.label}</span>{m.text}
                </span>
              ))}
              <DueBadge due={d.due} today={today} done={d.done} repeat={d.repeat} time={d.time} />
            </span>
          </Card>
        );
      })}
    </div>
  );
}
