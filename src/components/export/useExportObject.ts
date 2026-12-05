import { useCallback } from 'react';
import { useWorkspaceStoreApi } from '../../stores/WorkspaceContext';
import type { WorkspaceState } from '../../stores/useWorkspaceStore';
import { desktopExport, exportErrorText, type ExportBridge } from '../../lib/export/desktop';
import { exportObject, type ExportSource, type ExportSummary } from '../../lib/export/exportRun';
import { safeFileName } from '../../lib/export/fileNames';
import { showToast } from '../toast/toastStore';

/** The workspace as an export reads it. */
export function workspaceSource(s: WorkspaceState): ExportSource {
  return {
    objects: s.objects,
    types: s.objectTypes,
    tagsOf: (id) => s.tagMembership.get(id) ?? [],
    // Embeds made before collections store the old query id; its collection is `q:<id>`.
    collectionName: (id) => s.collectionDefs.find((d) => d.id === id || d.id === `q:${id}`)?.name ?? null,
    getDoc: s.getDoc,
    loadAttachment: s.loadAttachment,
  };
}

/** "3 files weren't on this device" — files a synced note points to that never arrived here. */
export function missingFilesText(summary: ExportSummary): string {
  const n = summary.missingFiles;
  if (!n) return '';
  return n === 1 ? "1 file wasn't on this device." : `${n} files weren't on this device.`;
}

/** An export's result: a finished one goes on its own, an error stays until dismissed. */
function exportToast(tone: 'done' | 'error', text: string, action?: { label: string; run: () => void }): void {
  showToast({ key: 'export', tone, text, action, duration: tone === 'error' ? null : undefined });
}

/** Save dialog, then the note and its files; the result (or the error) as a toast. Cancelling does nothing. */
export async function exportObjectToFile(s: WorkspaceState, objectId: string, bridge: ExportBridge): Promise<void> {
  const object = s.objects.find((o) => o.id === objectId);
  if (!object) {
    exportToast('error', "Couldn't export: this object no longer exists.");
    return;
  }
  try {
    const fileName = await bridge.chooseFile(`${safeFileName(object.title)}.md`);
    if (!fileName) return;
    const summary = await exportObject(objectId, fileName, workspaceSource(s), bridge.sink);
    const reveal = () => void bridge.reveal(fileName).catch((e: unknown) => exportToast('error', `Couldn't show the file: ${exportErrorText(e)}`));
    exportToast('done', [`Exported “${fileName}”.`, missingFilesText(summary)].filter(Boolean).join(' '), { label: 'Show', run: reveal });
  } catch (e) {
    exportToast('error', `Couldn't export: ${exportErrorText(e)}`);
  }
}

/** "Export as Markdown" for one object (More menu, ⌘K). */
export function useExportObject(bridge: ExportBridge = desktopExport): (objectId: string) => Promise<void> {
  const store = useWorkspaceStoreApi();
  return useCallback((objectId: string) => exportObjectToFile(store.getState(), objectId, bridge), [store, bridge]);
}
