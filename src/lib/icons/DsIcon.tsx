import { createElement, type ReactElement, type SVGProps } from 'react';
import { DS_ICONS, type DsIconName } from './dsIcons';

export interface DsIconProps extends Omit<SVGProps<SVGSVGElement>, 'ref'> {
  name: DsIconName;
  size?: number | string;
  /** Degrees: one glyph serves its mirrors (ChevRight → left, ArrowR → down). */
  rotate?: number;
  /** Lucide's prop, accepted (and ignored) so its call sites need no change. */
  absoluteStrokeWidth?: boolean;
}

/** One design-system glyph: currentColor line art on a 24px box, drawn at `size`. */
export function DsIcon({ name, size = 16, rotate, absoluteStrokeWidth: _abs, className, style, ...rest }: DsIconProps): ReactElement {
  const labelled = rest['aria-label'] !== undefined;
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.8}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden={labelled ? undefined : true} focusable="false"
      {...rest}
      className={className ? `ds-icon ${className}` : 'ds-icon'}
      style={rotate ? { ...style, transform: `rotate(${rotate}deg)` } : style}>
      {DS_ICONS[name].map(([tag, attrs], i) => createElement(tag, { key: i, ...attrs }))}
    </svg>
  );
}
