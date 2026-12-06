import { X, Plus, ArrowDown, ArrowUp } from '../../lib/icons/ui';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { Select } from '../ui/Select';
import { Check } from 'lucide-react';
import type { PropMeta } from '../../lib/collections/types';

type SortLevel = { prop: string; dir: 'asc' | 'desc' };

/** Kinds that make sense to group by (a finite set of bucket keys). */
const GROUPABLE_KINDS = new Set<string>(['label', 'relation', 'tags', 'object']);

/** A row of the Group menu: its label, and a check when it is the current choice. */
function MRow({ on, onClick, children }: { on?: boolean; onClick: () => void; children: React.ReactNode }): React.ReactElement {
  return (
    <button className={`qb-mrow${on ? ' on' : ''}`} onClick={onClick} type="button">
      {children}
      {on && <Check size={12} />}
    </button>
  );
}

export interface GroupBodyProps {
  reg: Record<string, PropMeta>;
  group: string[];
  onGroup: (g: string[]) => void;
  close: () => void;
}

/**
 * Group-by editor (kit single-level model): "None" + a radio list of groupable
 * props. The data model still carries `string[]`; we set `[]` or `[prop]`.
 * ponytail: single-level only — multi-level grouping UI was the unusable part and
 * the surfaces only group one level; re-add levels here if a real need appears.
 */
export function GroupBody({ reg, group, onGroup, close }: GroupBodyProps): React.ReactElement {
  // Dedupe by label so a built-in and a like-named union prop don't show twice.
  const seen = new Set<string>();
  const keys = Object.keys(reg).filter((k) => {
    if (!GROUPABLE_KINDS.has(reg[k].kind) || seen.has(reg[k].label)) return false;
    seen.add(reg[k].label);
    return true;
  });
  const current = group[0] ?? null;
  return (
    <div className="q-groupby">
      <MRow on={current === null} onClick={() => { onGroup([]); close(); }}>None</MRow>
      {keys.map((k) => (
        <MRow key={k} on={current === k} onClick={() => { onGroup([k]); close(); }}>
          {reg[k].label}
        </MRow>
      ))}
    </div>
  );
}

export interface SortBodyProps {
  reg: Record<string, PropMeta>;
  sort: SortLevel[];
  onSort: (s: SortLevel[]) => void;
}

/** Multi-level sort editor: a row per level (property, direction, remove), all 28px. */
export function SortBody({ reg, sort, onSort }: SortBodyProps): React.ReactElement {
  const keys = Object.keys(reg);
  const first = keys[0] ?? '';
  return (
    <div className="qb-sortpanel">
      {sort.map((l, i) => (
        <div className="qb-sortrow" key={i}>
          <Select
            size="sm"
            className="qb-sortrow__prop"
            aria-label={`Sort level ${i + 1} property`}
            value={l.prop}
            onChange={(e) => onSort(sort.map((x, j) => (j === i ? { ...x, prop: e.target.value } : x)))}
          >
            {keys.map((k) => (
              <option key={k} value={k}>{reg[k].label}</option>
            ))}
          </Select>
          <IconButton
            size="sm"
            label={l.dir === 'asc' ? 'Ascending' : 'Descending'}
            aria-label={`Sort level ${i + 1} direction: ${l.dir === 'asc' ? 'ascending' : 'descending'}`}
            onClick={() =>
              onSort(sort.map((x, j) => (j === i ? { ...x, dir: x.dir === 'asc' ? 'desc' : 'asc' } : x)))
            }
          >
            {l.dir === 'asc' ? <ArrowUp /> : <ArrowDown />}
          </IconButton>
          <IconButton size="sm" label="Remove sort" onClick={() => onSort(sort.filter((_, j) => j !== i))}>
            <X />
          </IconButton>
        </div>
      ))}
      <Button variant="ghost" size="sm" className="qb-sortadd" leadingIcon={<Plus />} onClick={() => onSort([...sort, { prop: first, dir: 'asc' }])}>
        Add sort
      </Button>
    </div>
  );
}
