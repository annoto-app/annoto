// Two devices deleted the same object before either synced (spec §9): one Trash entry stays, holding the copy of the
// object edited last, so an edit one of them made before its delete is never lost. It keeps the first delete's time:
// the 30 days run from there.
import type { Row } from './canonical';

/** When the object in an entry's snapshot was last edited (lib/db/TrashRepo.ts TrashSnapshot); '' when unknown. */
function editedAt(entry: Row): string {
  try {
    const s = JSON.parse(String(entry.snapshot)) as { object?: { updated_at?: unknown }; docUpdatedAt?: unknown } | null;
    const times = [s?.object?.updated_at, s?.docUpdatedAt].filter((v): v is string => typeof v === 'string');
    return times.sort().at(-1) ?? '';
  } catch {
    return '';
  }
}

/** The merged entry; a tie keeps remote, as mergeRow does. No version is kept aside: both are the same object. */
export function mergeTrash(local: Row, remote: Row): Row {
  const kept = editedAt(local) > editedAt(remote) ? local : remote;
  const first = String(local.deleted_at ?? '') < String(remote.deleted_at ?? '') ? local.deleted_at : remote.deleted_at;
  return { ...kept, deleted_at: first };
}
