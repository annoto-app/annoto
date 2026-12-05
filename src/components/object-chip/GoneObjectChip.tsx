import type { ReactElement } from 'react';
import type { TrashEntry } from '../../lib/db/TrashRepo';
import { objectLabel } from '../../lib/objectLabel';
import { ObjectChip } from '../ui/ObjectChip';
import { Button } from '../ui/Button';

interface Props {
  /** Set while the object waits in the Trash. */
  entry?: TrashEntry;
  onRestore?: (id: string) => void;
}

/** A reference to an object that is gone: its title, "In Trash" and Restore while it is in the Trash;
 *  "Deleted" once it is gone for good (or never reached this device). Shared by property chips and mentions. */
export function GoneObjectChip({ entry, onRestore }: Props): ReactElement {
  const title = entry ? objectLabel(entry.title) : 'Deleted';
  return (
    <>
      <ObjectChip variant="inline" title={title} disabled />
      {entry && <span className="object-ref-note">In Trash</span>}
      {entry && onRestore && (
        <Button variant="ghost" size="sm" aria-label={`Restore ${title}`} onClick={() => onRestore(entry.id)}>Restore</Button>
      )}
    </>
  );
}
