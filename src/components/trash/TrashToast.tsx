import { useEffect, useState } from 'react';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { objectLabel } from '../../lib/objectLabel';

/** How long the Undo stays offered after a delete. */
export const UNDO_MS = 6000;

/** After any delete (sidebar, the object's menu): one line saying where it went, with Undo. */
export function TrashToast() {
  const last = useWorkspaceSelector((s) => s.lastTrashed);
  const restoreObject = useWorkspaceSelector((s) => s.restoreObject);
  // The delete this toast has timed out on: a later delete shows again.
  const [expired, setExpired] = useState<string | null>(null);
  const key = last ? `${last.id}@${last.deletedAt}` : null;

  useEffect(() => {
    if (!key) return;
    const t = setTimeout(() => setExpired(key), UNDO_MS);
    return () => clearTimeout(t);
  }, [key]);

  if (!last || expired === key) return null;
  return (
    <div className="ibx-toast" role="status">
      <span>Moved “{objectLabel(last.title)}” to Trash</span>
      <button type="button" className="ibx-toast__undo" onClick={() => void restoreObject(last.id)}>Undo</button>
    </div>
  );
}
