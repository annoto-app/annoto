// Version history (lib/db/VersionRepo.ts): the versions of a note kept on this device, and putting one back. Kept out
// of useWorkspaceStore.ts, which spreads it in.
import type { Repos } from '../lib/db/index';
import type { DocVersion, VersionReason } from '../lib/db/VersionRepo';
import type { ProseMirrorJSON } from '../types/domain';
import { parseDoc } from '../lib/editor/docShape';
import { canonicalJson } from '../lib/sync/canonical';

export interface VersionActions {
  /** The note's kept versions, newest first. */
  listVersions(objectId: string): Promise<DocVersion[]>;
  /** A version's doc as JSON text, exactly as it was saved; null when it is gone. */
  versionText(versionId: number): Promise<string | null>;
  /** Makes `docText` (a version's) the note's doc, and returns the doc text it replaced (null: none), for an Undo. That
   *  doc is kept as a version first too, so the restore can still be undone after the Undo is gone. */
  restoreVersion(objectId: string, docText: string): Promise<string | null>;
  /** When notes were saved between two instants, as the version history kept it (the Weekly review). */
  savedBetween(from: string, to: string): Promise<{ objectId: string; at: string }[]>;
}

interface StoreSlice {
  saveDoc(objectId: string, doc: ProseMirrorJSON, base?: ProseMirrorJSON, keep?: VersionReason): Promise<void>;
}

interface Deps {
  repos: Repos;
  get: () => StoreSlice;
  /** Reloads an open editor of these objects onto their new doc. */
  bumpDocReplaced: (ids: string[]) => void;
}

export function versionActions({ repos, get, bumpDocReplaced }: Deps): VersionActions {
  return {
    listVersions: (objectId) => repos.versions.list(objectId),
    versionText: (versionId) => repos.versions.text(versionId),
    savedBetween: (from, to) => repos.versions.savedBetween(from, to),
    async restoreVersion(objectId, docText) {
      const doc = parseDoc(docText);
      if (!doc) throw new Error("This version can't be read, so it was not restored.");
      const replaced = await repos.objectDocs.get(objectId);
      await get().saveDoc(objectId, doc, undefined, 'restore');
      // saveDoc reports a failure in the workspace's error line and resolves: check the note holds the version now.
      if (canonicalJson(await repos.objectDocs.get(objectId)) !== canonicalJson(doc)) throw new Error("The version couldn't be restored.");
      bumpDocReplaced([objectId]);
      return replaced && JSON.stringify(replaced);
    },
  };
}
