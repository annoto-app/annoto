import type { ReactElement } from 'react';
import { resolveTypeIcon } from '../../lib/icons/typeIcon';
import { typeTint } from './typeTint';

/** The type's glyph on its own tint; `lg` heads the type's page. */
export function TypeBadge({ icon, color, size = 'md' }: { icon: string | null; color: string | null; size?: 'md' | 'lg' }): ReactElement {
  return <span className={size === 'lg' ? 'type-badge type-badge--lg' : 'type-badge'} style={typeTint(color)} aria-hidden="true">{resolveTypeIcon(icon)}</span>;
}
