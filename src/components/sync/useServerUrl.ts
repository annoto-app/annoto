import { useEffect, useState } from 'react';
import type { SyncConfigBridge } from '../../lib/sync/desktopSync';

/** The server address Rust keeps; null until read, or when it cannot be (the row is left out). */
export function useServerUrl(config: SyncConfigBridge): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    config.get().then(
      (saved) => live && setUrl(saved?.url ?? null),
      () => live && setUrl(null),
    );
    return () => {
      live = false;
    };
  }, [config]);
  return url;
}
