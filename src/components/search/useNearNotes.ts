import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import type { SearchHit } from '../../lib/db/SearchRepo';

/** Typing has to rest this long: a search by meaning takes the model a moment, and half a word means little. */
const REST_MS = 250;
const MIN_CHARS = 3;
const NONE: SearchHit[] = [];

/**
 * ⌘K's By meaning rows for `query` ('' for none), a moment after the rows the words found. `onArrive` runs in the same
 * update that shows them, so the list can keep its selection where it was.
 */
export function useNearNotes(query: string, onArrive: (found: SearchHit[]) => void): SearchHit[] {
  const searchByMeaning = useWorkspaceSelector((s) => s.searchByMeaning);
  const [near, setNear] = useState<{ query: string; hits: SearchHit[] }>({ query: '', hits: NONE });
  const arrive = useRef(onArrive);
  useLayoutEffect(() => { arrive.current = onArrive; });
  // Back to the words it last found for: they are on show already.
  const known = near.query === query;
  useEffect(() => {
    if (known || query.length < MIN_CHARS) return;
    let live = true;
    const timer = setTimeout(() => {
      searchByMeaning(query).then(
        (hits) => { if (live && hits?.length) { setNear({ query, hits }); arrive.current(hits); } },
        (e: unknown) => console.warn('[annoto] could not search by meaning:', e),
      );
    }, REST_MS);
    return () => { live = false; clearTimeout(timer); };
  }, [query, known, searchByMeaning]);
  // What was found for the words before is not about these.
  return known ? near.hits : NONE;
}
