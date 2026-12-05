import { useEffect, useState, type ReactElement } from 'react';
import { Button } from '../ui/Button';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useRunningSync } from '../../stores/syncController';
import { UNSYNCED_DEVICE, type SyncConflict } from '../../lib/db/ConflictRepo';
import { docToPlainText } from '../../lib/editor/content';
import { warnInConsole } from '../../lib/sync/scheduler';
import type { ProseMirrorJSON } from '../../types/domain';
import './conflict.css';

/** The kept versions of one object. Read again after every guarded write, which every sync reload makes. */
function useObjectConflicts(objectId: string): SyncConflict[] {
  const listConflicts = useWorkspaceSelector((s) => s.listConflicts);
  const catalogVersion = useWorkspaceSelector((s) => s.catalogVersion);
  const [all, setAll] = useState<SyncConflict[]>([]);
  useEffect(() => {
    let live = true;
    listConflicts().then(
      (list) => live && setAll(list),
      (e: unknown) => warnInConsole('reading the kept sync versions failed', e),
    );
    return () => {
      live = false;
    };
  }, [listConflicts, catalogVersion]);
  return all.filter((c) => c.objectId === objectId);
}

function parse<T>(text: string): T | null {
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

/** The other version, read-only and as text: enough to compare and copy back what matters. */
function OtherVersion({ conflict }: { conflict: SyncConflict }): ReactElement {
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const propertyName = (id: string) => objectTypes.flatMap((t) => t.properties).find((p) => p.id === id)?.name ?? id;
  if (conflict.kind === 'doc') {
    const doc = parse<ProseMirrorJSON>(conflict.payload);
    return <pre className="conflict-card__doc" aria-label="The other version">{doc ? docToPlainText(doc) : conflict.payload}</pre>;
  }
  const fields = parse<{ column: string; key?: string; lost: unknown }[]>(conflict.payload) ?? [];
  return (
    <dl className="conflict-card__fields" aria-label="The other values">
      {fields.map((f) => (
        <div key={`${f.column}:${f.key ?? ''}`}>
          <dt>{f.key ? propertyName(f.key) : f.column}</dt>
          <dd>{typeof f.lost === 'string' ? f.lost : JSON.stringify(f.lost)}</dd>
        </div>
      ))}
    </dl>
  );
}

/** An object an edit kept after a delete (sync's update wins): why it is back, and the way to delete it again. Either
 *  button removes the notice on every device. */
function KeptCard({ conflict, own }: { conflict: SyncConflict; own: string | null }): ReactElement {
  const dismissConflict = useWorkspaceSelector((s) => s.dismissConflict);
  const deleteObject = useWorkspaceSelector((s) => s.deleteObject);
  const deletedOn = parse<{ deletedOn?: unknown }>(conflict.payload)?.deletedOn;
  const text = own !== null && deletedOn === own
    ? 'You deleted this note here while another device was editing it. Annoto kept it, with those edits.'
    : 'Another device deleted this note while it was being edited. Annoto kept it, with the edits.';
  const moveToTrash = async () => {
    await dismissConflict(conflict.id);
    await deleteObject(conflict.objectId);
  };
  return (
    <div className="conflict-card" role="status">
      <p className="conflict-card__text">{text}</p>
      <div className="conflict-card__actions">
        <Button variant="secondary" size="sm" onClick={() => void moveToTrash()}>Move to Trash</Button>
        <Button variant="ghost" size="sm" onClick={() => void dismissConflict(conflict.id)}>Done</Button>
      </div>
    </div>
  );
}

function ConflictCard({ conflict, own }: { conflict: SyncConflict; own: string | null }): ReactElement {
  const dismissConflict = useWorkspaceSelector((s) => s.dismissConflict);
  const [shown, setShown] = useState(false);
  if (conflict.kind === 'kept') return <KeptCard conflict={conflict} own={own} />;
  const where = conflict.device === own || conflict.device === UNSYNCED_DEVICE ? 'here' : `on another device (${conflict.device.slice(0, 6)})`;
  const text = conflict.kind === 'doc'
    ? `This note was changed in two places at once. The version written ${where} is kept aside.`
    : `Some properties were changed in two places at once. The values set ${where} are kept aside.`;
  return (
    <div className="conflict-card" role="status">
      <p className="conflict-card__text">{text}</p>
      <div className="conflict-card__actions">
        <Button variant="secondary" size="sm" onClick={() => setShown((v) => !v)}>
          {shown ? 'Hide it' : conflict.kind === 'doc' ? 'Show the other version' : 'Show the other values'}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => void dismissConflict(conflict.id)}>Done</Button>
      </div>
      {shown && <OtherVersion conflict={conflict} />}
    </div>
  );
}

/** Over an open note: each version a sync merge kept aside for it, and the notice that an edit kept it after a delete
 *  (sync_conflicts). Done removes it on every device. */
export function ConflictBanner({ objectId }: { objectId: string }): ReactElement | null {
  const conflicts = useObjectConflicts(objectId);
  const own = useRunningSync()?.deviceId ?? null;
  if (conflicts.length === 0) return null;
  return <>{conflicts.map((c) => <ConflictCard key={c.id} conflict={c} own={own} />)}</>;
}
