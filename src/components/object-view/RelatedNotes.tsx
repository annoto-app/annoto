import { useEffect, useState, type ReactElement } from 'react';
import { ChevronRight } from '../../lib/icons/ui';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useNav } from '../../stores/NavContext';
import type { SearchHit } from '../../lib/db/SearchRepo';
import { ObjectRefChip } from '../object-chip/ObjectRefChip';
import { ObjectRefList } from '../object-chip/ObjectRefList';
import { Collapse } from '../ui/Collapse';

/** How many related notes are listed. */
const RELATED_LIMIT = 5;

interface Props {
  objectId: string;
}

/**
 * Under Unlinked mentions, folded: the notes on the same subject as this one (stores/meaningReads.ts),
 * leaving out those already linked to or from it. Not shown when none is. Mount it with `key={objectId}`.
 * ponytail: looked up once per opening of the note; what is typed meanwhile counts the next time.
 */
export function RelatedNotes({ objectId }: Props): ReactElement | null {
  const relatedNotes = useWorkspaceSelector((s) => s.relatedNotes);
  const { openTarget } = useNav();
  const [open, setOpen] = useState(false);
  const [hits, setHits] = useState<SearchHit[]>([]);

  useEffect(() => {
    let cancelled = false;
    relatedNotes(objectId, RELATED_LIMIT).then(
      (found) => { if (!cancelled) setHits(found); },
      (e: unknown) => console.warn('[annoto] could not look for related notes:', e),
    );
    return () => { cancelled = true; };
  }, [relatedNotes, objectId]);

  if (hits.length === 0) return null;

  return (
    <section aria-label="Related" className="linked-references unlinked-mentions">
      <h2>
        <button type="button" className="unlinked-mentions__toggle" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <ChevronRight size={14} aria-hidden="true" />
          Related
        </button>
      </h2>
      <Collapse open={open}>
        <ObjectRefList>
          {hits.map((h) => (
            <li key={h.objectId}>
              <ObjectRefChip objectId={h.objectId} variant="row" menu snippet={h.snippet || undefined} onSelect={(id) => openTarget({ kind: 'object', objectId: id })} />
            </li>
          ))}
        </ObjectRefList>
      </Collapse>
    </section>
  );
}
