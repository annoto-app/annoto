import type { CSSProperties, ReactElement, ReactNode } from 'react';
import { isUnset } from '../../lib/collections/engine';
import type { SourceDef } from '../../lib/collections/types';
import type { ObjectType } from '../../types/domain';
import { asTypeColor } from '../../lib/typeColor';
import { resolveTypeIcon } from '../../lib/icons/typeIcon';
import { pluralLabel } from '../../lib/objectLabel';
import { CheckSquare, Layers } from '../../lib/icons/ui';
import { Button } from '../ui/Button';

function Chip({ icon, color, pressed, onClick, children }: { icon: ReactNode; color?: string | null; pressed: boolean; onClick: () => void; children: ReactNode }): ReactElement {
  const hue = asTypeColor(color);
  return (
    <button type="button" className="cv-chip" aria-pressed={pressed} onClick={onClick}
      style={hue ? ({ '--_s': `var(--type-${hue}-solid)`, '--_b': `var(--type-${hue}-soft)` } as CSSProperties) : undefined}>
      <span className="cv-chip__ic" aria-hidden="true">{icon}</span>
      {children}
    </button>
  );
}

interface Props {
  source: SourceDef;
  types: readonly ObjectType[];
  onSource: (source: SourceDef) => void;
  onDone: () => void;
}

/** A new collection's first step: what goes in it, one click each. It stays while the list fills up below, until Done. */
export function CollectionStart({ source, types, onSource, onDone }: Props): ReactElement {
  const picked = source.entity === 'object' && source.typeIds !== 'any' ? source.typeIds : [];
  const toggle = (id: string) =>
    onSource({ entity: 'object', typeIds: picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id] });
  const nothing: SourceDef = { entity: 'object', typeIds: [] };
  const all = source.entity === 'object' && source.typeIds === 'any';
  const todos = source.entity === 'block';
  return (
    <section className="cv-start" aria-labelledby="cv-start-title">
      <h2 id="cv-start-title" className="cv-start__title">What goes in it?</h2>
      <p className="cv-start__hint">Pick one or more. Filter narrows it down later.</p>
      <div className="cv-start__chips" role="group" aria-labelledby="cv-start-title">
        {types.map((t) => (
          <Chip key={t.id} icon={resolveTypeIcon(t.icon)} color={t.color} pressed={picked.includes(t.id)} onClick={() => toggle(t.id)}>{pluralLabel(t.name)}</Chip>
        ))}
        <Chip icon={<CheckSquare />} color="green" pressed={todos} onClick={() => onSource(todos ? nothing : { entity: 'block' })}>To-dos</Chip>
        <Chip icon={<Layers />} pressed={all} onClick={() => onSource(all ? nothing : { entity: 'object', typeIds: 'any' })}>Every object</Chip>
      </div>
      {!isUnset(source) && <Button size="sm" variant="secondary" onClick={onDone}>Done</Button>}
    </section>
  );
}
