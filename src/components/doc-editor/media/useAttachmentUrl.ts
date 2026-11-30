import { useEffect, useState } from 'react';
import { useWorkspaceStoreApi } from '../../../stores/WorkspaceContext';
import { base64ToBlob } from '../../../lib/media/media';

/** Object URLs by attachment id, shared by every view (a note re-renders often). ponytail: never revoked; fine for a session's worth of media. */
const urls = new Map<string, Promise<string | null>>();

/** Reuse the local preview of a just-saved file instead of reading it back from the DB. */
export function primeAttachmentUrl(id: string, url: string): void {
  urls.set(id, Promise.resolve(url));
}

export type AttachmentUrl = { status: 'loading' } | { status: 'ready'; url: string } | { status: 'missing' };

export function useAttachmentUrl(id: string | null): AttachmentUrl {
  const store = useWorkspaceStoreApi();
  const [result, setResult] = useState<{ id: string; value: AttachmentUrl } | null>(null);
  useEffect(() => {
    if (!id) return;
    let alive = true;
    if (!urls.has(id)) {
      urls.set(id, store.getState().loadAttachment(id).then((a) => (a ? URL.createObjectURL(base64ToBlob(a.data, a.mime)) : null)));
    }
    urls.get(id)!.then(
      (url) => alive && setResult({ id, value: url ? { status: 'ready', url } : { status: 'missing' } }),
      () => { urls.delete(id); if (alive) setResult({ id, value: { status: 'missing' } }); },
    );
    return () => { alive = false; };
  }, [id, store]);
  return result && result.id === id ? result.value : { status: 'loading' };
}
