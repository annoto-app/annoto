import { ChevronLeft, ChevronRight, Trash2 } from '../../lib/icons/ui';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';

export interface ViewOptionsProps {
  name: string;
  index: number;
  total: number;
  onRename: (name: string) => void;
  onMove: (dir: -1 | 1) => void;
  onDelete: () => void;
  close: () => void;
}

/**
 * Per-view options menu (rename / reorder / delete) shown in a popover.
 * The first view is the collection's default (it opens on navigation).
 */
export function ViewOptions({ name, index, total, onRename, onMove, onDelete, close }: ViewOptionsProps): React.ReactElement {
  return (
    <div className="cv-vopts">
      <Input
        size="sm"
        aria-label="View name"
        defaultValue={name}
        // Commit live, not on blur — closing the popover would otherwise drop the edit.
        onChange={(e) => { const v = e.currentTarget.value.trim(); if (v) onRename(v); }}
      />
      <div className="cv-vopts__row">
        <Button variant="ghost" size="sm" leadingIcon={<ChevronLeft size={14} />} disabled={index === 0} onClick={() => onMove(-1)}>
          Move left
        </Button>
        <Button variant="ghost" size="sm" leadingIcon={<ChevronRight size={14} />} disabled={index === total - 1} onClick={() => onMove(1)}>
          Move right
        </Button>
      </div>
      <Button
        variant="ghost"
        size="sm"
        leadingIcon={<Trash2 size={14} />}
        disabled={total <= 1}
        onClick={() => { onDelete(); close(); }}
        className="cv-vopts__del"
      >
        Delete view
      </Button>
      <p className="cv-vopts__hint">{index === 0 ? 'Default view' : 'First view opens by default'}</p>
    </div>
  );
}
