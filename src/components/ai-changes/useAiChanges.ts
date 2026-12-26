import { useEffect, useState } from 'react';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import type { AiChange } from '../../lib/db/AiChangeRepo';

/** What AI clients changed, newest first, read again after each change and undo; null until it is read. */
export function useAiChanges(): AiChange[] | null {
  const listAiChanges = useWorkspaceSelector((s) => s.listAiChanges);
  const version = useWorkspaceSelector((s) => s.aiChangesVersion);
  const [changes, setChanges] = useState<AiChange[] | null>(null);
  useEffect(() => {
    let live = true;
    listAiChanges().then(
      (list) => { if (live) setChanges(list); },
      (e: unknown) => console.warn('[annoto] could not read what your AI changed:', e),
    );
    return () => { live = false; };
  }, [listAiChanges, version]);
  return changes;
}
