import type { CSSProperties } from 'react';
import { asTypeColor } from '../../lib/typeColor';

/** A type's color as the two custom properties its badge, picker and pages are drawn with. */
export function typeTint(color: string | null | undefined): CSSProperties | undefined {
  const c = asTypeColor(color);
  return c ? ({ '--_solid': `var(--type-${c}-solid)`, '--_soft': `var(--type-${c}-soft)` } as CSSProperties) : undefined;
}
