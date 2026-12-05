import type { CSSProperties, ReactElement } from 'react';
import { TYPE_COLORS } from '../../lib/typeColor';
import { TYPE_ICON_KEYS, resolveTypeIcon } from '../../lib/icons/typeIcon';

/** Glyph picker for a type or collection. A custom emoji already set stays pickable up front. */
export function IconPicks({ value, onChange, label = 'Icon' }: { value: string; onChange: (icon: string) => void; label?: string }): ReactElement {
  const choices: string[] = value && !(TYPE_ICON_KEYS as string[]).includes(value) ? [value, ...TYPE_ICON_KEYS] : TYPE_ICON_KEYS;
  return (
    <div className="icon-picks" role="group" aria-label={label}>
      {choices.map((k) => (
        <button key={k} type="button" className="icon-pick" aria-label={k} data-tooltip={k} aria-pressed={value === k} onClick={() => onChange(k)}>
          {resolveTypeIcon(k)}
        </button>
      ))}
    </div>
  );
}

/** The design-system color swatches, with a 'no color' first. */
export function ColorSwatches({ value, onChange }: { value: string; onChange: (color: string) => void }): ReactElement {
  return (
    <div className="swatches" role="group" aria-label="Color">
      <button type="button" className="swatch swatch--none" aria-label="No color" aria-pressed={!value} onClick={() => onChange('')} />
      {TYPE_COLORS.map((c) => (
        <button
          key={c}
          type="button"
          className="swatch"
          aria-label={c}
          aria-pressed={value === c}
          style={{ '--_solid': `var(--type-${c}-solid)`, '--_soft': `var(--type-${c}-soft)` } as CSSProperties}
          onClick={() => onChange(c)}
        />
      ))}
    </div>
  );
}
