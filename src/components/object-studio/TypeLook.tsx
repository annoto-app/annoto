import type { ReactElement } from 'react';
import { ColorSwatches, IconPicks } from '../ui/AppearancePickers';
import { typeTint } from './typeTint';

interface Props {
  icon: string | null;
  color: string | null;
  onIcon: (icon: string) => void;
  onColor: (color: string | null) => void;
}

/** A type's color and icon, for a popover: the icons wear the color picked. */
export function TypeLook({ icon, color, onIcon, onColor }: Props): ReactElement {
  return (
    <div className="type-look" style={typeTint(color)}>
      <ColorSwatches value={color ?? ''} onChange={(c) => onColor(c || null)} />
      <IconPicks value={icon ?? ''} onChange={onIcon} />
    </div>
  );
}
