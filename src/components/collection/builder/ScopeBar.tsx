import React from 'react';
import type { SourceDef } from '../../../lib/collections/types';

export interface ScopeBarProps {
  source: SourceDef;
  types: { id: string; name: string }[];
  onChange: (s: SourceDef) => void;
}

/**
 * Source picker (kit `.q-scope`): a native select for the entity + a checkbox
 * list for object types. Native controls so it works inside the Filter popover
 * without nested popovers / clipping.
 */
export function ScopeBar({ source, types, onChange }: ScopeBarProps): React.ReactElement {
  const typeIds = source.entity === 'object' ? source.typeIds : 'any';

  const handleEntityChange = (entity: 'object' | 'block') => {
    onChange(entity === 'block' ? { entity: 'block' } : { entity: 'object', typeIds: 'any' });
  };

  const handleAllTypes = () => {
    if (source.entity === 'object') onChange({ entity: 'object', typeIds: 'any' });
  };

  const handleTypeToggle = (typeId: string) => {
    if (source.entity !== 'object') return;
    const arr = Array.isArray(source.typeIds) ? source.typeIds : [];
    const next = arr.includes(typeId) ? arr.filter((x) => x !== typeId) : [...arr, typeId];
    onChange({ entity: 'object', typeIds: next.length ? next : 'any' });
  };

  return (
    <div className="q-scope">
      <span className="q-scope__k">From</span>
      <select
        className="q-select"
        aria-label="Source"
        value={source.entity}
        onChange={(e) => handleEntityChange(e.target.value as 'object' | 'block')}
      >
        <option value="object">Objects</option>
        <option value="block">Todo blocks</option>
      </select>
      {source.entity === 'object' && (
        <div className="q-types" role="group" aria-label="Types">
          <label className="q-val">
            <input type="checkbox" checked={typeIds === 'any'} onChange={handleAllTypes} />
            All types
          </label>
          {types.map((t) => {
            const arr = Array.isArray(typeIds) ? typeIds : [];
            return (
              <label key={t.id} className="q-val">
                <input type="checkbox" checked={arr.includes(t.id)} onChange={() => handleTypeToggle(t.id)} />
                {t.name}
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}
