import { useRef, useState, type ReactElement } from 'react';
import { useWorkspaceSelector, useWorkspaceStoreApi } from '../../stores/WorkspaceContext';
import { useNav } from '../../stores/NavContext';
import { keepWeekAsNote, weekNoteOf } from '../../lib/review/note';
import { Button } from '../ui/Button';
import type { RecapState } from './useWeekRecap';
import type { WeekReview } from './useWeekReview';
import { noteInput, titleLookup } from './reviewInputs';

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * Keeps the week as a note of the Weekly review type, with the recap when one was written, and opens it; once kept,
 * the button opens that note instead (lib/review/note).
 */
export function KeepWeekNote({ start, review, recap }: { start: string; review: WeekReview; recap: RecapState }): ReactElement {
  const ws = useWorkspaceStoreApi();
  const objects = useWorkspaceSelector((s) => s.objects);
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const { openTarget } = useNav();
  const [making, setMaking] = useState(false);
  // A ref, not state: a second click in the same tick must see the first one.
  const busy = useRef(false);
  const kept = weekNoteOf(objects, objectTypes, start);
  const open = (id: string) => openTarget({ kind: 'object', objectId: id });

  async function keep(): Promise<void> {
    if (busy.current) return;
    busy.current = true;
    setMaking(true);
    try {
      const text = recap.status === 'written' ? recap.text : null;
      open(await keepWeekAsNote(ws, noteInput(review, start, titleLookup(objects), text)));
    } catch (e) {
      ws.setState({ error: message(e) });
    } finally {
      busy.current = false;
      setMaking(false);
    }
  }

  if (kept) {
    return <Button variant="secondary" size="sm" data-tooltip={`Open “${kept.title}”`} aria-description={`Open “${kept.title}”`} onClick={() => open(kept.id)}>Open its note</Button>;
  }
  return (
    <Button variant="secondary" size="sm" data-tooltip="A note of this review, to write in and link to" aria-description="A note of this review, to write in and link to" aria-disabled={making || undefined} onClick={() => void keep()}>
      Keep as a note
    </Button>
  );
}
