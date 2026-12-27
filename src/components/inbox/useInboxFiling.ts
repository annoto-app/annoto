import { useCallback, useRef, useState } from 'react';
import { useWorkspaceStoreApi } from '../../stores/WorkspaceContext';
import { objectLabel } from '../../lib/objectLabel';
import type { AnnotoObject } from '../../types/domain';
import { runToastAction, showToast, undoKeyHint } from '../toast/toastStore';

export interface Filing {
  item: AnnotoObject;
  /** What the toast says once it is done. */
  said: string;
  write: () => Promise<void>;
  /** The note a link filing wrote into: Undo takes the link out of it. */
  linkedTo?: string;
  /** Undo has put it back. */
  undone: () => void;
}

/** Filing captures: each leaves the list at once. What fails comes back, and is said. */
export function useInboxFiling() {
  const ws = useWorkspaceStoreApi();
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(new Set());
  // Items on their way out: a second press of the key before the list has heard of the first does nothing.
  const busy = useRef(new Set<string>());
  const links = useRef<Promise<void>>(Promise.resolve());
  // The Undo toast of the last triage step: ⌘Z runs it while it is on screen.
  const lastToast = useRef<string | null>(null);

  // A link reads its note, appends and saves: two of them into one note take turns, or one would overwrite the other.
  const run = useCallback((job: () => Promise<void>, linkedTo?: string) => {
    if (linkedTo) links.current = links.current.then(job);
    else void job();
  }, []);

  const failed = useCallback((what: string, item: AnnotoObject, error: string) => {
    showToast({ key: `inbox-failed:${item.id}`, tone: 'error', duration: null, text: `Couldn't ${what} “${objectLabel(item.title)}”. ${error}` });
  }, []);

  const offerUndo = useCallback(({ item, said, linkedTo, undone }: Filing) => {
    const restore = () => run(async () => {
      await ws.getState().inboxRestore(item, linkedTo);
      const { error } = ws.getState();
      if (error) failed('put back', item, error);
      else undone();
    }, linkedTo);
    lastToast.current = showToast({ key: 'inbox', tone: 'done', text: said, action: { label: 'Undo', hint: undoKeyHint(), run: restore } });
  }, [ws, run, failed]);

  /** False when this one is already on its way. */
  const file = useCallback((filing: Filing): boolean => {
    const { item, write } = filing;
    if (busy.current.has(item.id)) return false;
    busy.current.add(item.id);
    setLeaving((ids) => new Set(ids).add(item.id));
    run(async () => {
      await write();
      const { error } = ws.getState();
      busy.current.delete(item.id);
      setLeaving((ids) => new Set([...ids].filter((id) => id !== item.id)));
      if (error) failed('file', item, error);
      else offerUndo(filing);
    }, filing.linkedTo);
    return true;
  }, [ws, run, failed, offerUndo]);

  /** ⌘Z: false when no Undo is on screen. */
  const undoLast = useCallback(() => (lastToast.current ? runToastAction(lastToast.current) : false), []);

  return { leaving, file, undoLast };
}
