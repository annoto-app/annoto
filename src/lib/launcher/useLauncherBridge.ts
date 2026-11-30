import { useEffect } from 'react';
import { emitTo, listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type { WorkspaceStore } from '../../stores/useWorkspaceStore';
import type { ViewTarget } from '../nav/target';
import { handleLauncherRequest, parseLauncherRequest } from './bridge';

/** Serve the quick-actions launcher window: it sends `launcher://request` events (JSON
 *  strings) here and gets `launcher://reply` back. No-op outside Tauri. */
export function useLauncherBridge(store: WorkspaceStore, openTarget: (t: ViewTarget) => void): void {
  useEffect(() => {
    if (!('__TAURI_INTERNALS__' in window)) return;
    const unlisten = listen<string>('launcher://request', async ({ payload }) => {
      const req = parseLauncherRequest(payload);
      if (!req) return;
      const s = store.getState();
      const reply = await handleLauncherRequest(req, {
        searchHits: s.searchHits,
        typeOf: (objectId) => {
          const { objects, objectTypes } = store.getState();
          const typeId = objects.find((o) => o.id === objectId)?.typeId;
          const t = objectTypes.find((x) => x.id === typeId);
          return t ? { name: t.name, icon: t.icon ?? null, color: t.color ?? null } : undefined;
        },
        captureBlock: s.captureBlock,
        saveAttachment: s.saveAttachment,
        openObject: (objectId) => {
          const w = getCurrentWindow();
          void w.unminimize().then(() => w.show()).then(() => w.setFocus());
          openTarget({ kind: 'object', objectId });
        },
      });
      await emitTo('launcher', 'launcher://reply', reply);
    });
    return () => { void unlisten.then((f) => f()); };
  }, [store, openTarget]);
}
