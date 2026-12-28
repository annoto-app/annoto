import { useEffect, useState } from 'react';
import { ViewShell } from '../shell/ViewShell';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { Trash2 } from '../../lib/icons/ui';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useNav } from '../../stores/NavContext';
import { relativeTime } from '../../lib/date/relativeTime';
import { asTypeColor } from '../../lib/typeColor';
import { resolveTypeIcon } from '../../lib/icons/typeIcon';
import { objectLabel } from '../../lib/objectLabel';
import { TRASH_DAYS, type TrashEntry } from '../../lib/db/TrashRepo';
import { ListMotion } from '../ui/ListMotion';
import { Rolling } from '../ui/Rolling';

/** 'all' asks before emptying the Trash; an id asks before deleting that one entry for good. */
type Confirm = 'all' | string | null;

interface Notice {
  text: string;
  /** Restored: the object to open. */
  openId?: string;
}

const deletedWhen = (iso: string) => {
  const rel = relativeTime(iso);
  return `Deleted ${rel.charAt(0).toLowerCase()}${rel.slice(1)}`;
};

/** Deleted objects, kept for TRASH_DAYS on every synced device: restore one, delete it for good, or empty the Trash. */
export function TrashView() {
  const trash = useWorkspaceSelector((s) => s.trash);
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const restoreObject = useWorkspaceSelector((s) => s.restoreObject);
  const deleteForGood = useWorkspaceSelector((s) => s.deleteForGood);
  const { openTarget } = useNav();
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  const restore = async (entry: TrashEntry) => {
    const label = objectLabel(entry.title);
    const result = await restoreObject(entry.id);
    if (result === 'restored') setNotice({ text: `Restored “${label}”.`, openId: entry.id });
    else if (result === 'exists') setNotice({ text: `“${label}” is in your notes again, so it stays here.` });
  };
  const purge = (ids?: string[]) => {
    setConfirm(null);
    setNotice(null);
    void deleteForGood(ids);
  };
  // On window: a clicked button takes no focus in the desktop app's webview, so it would not hear the key.
  useEffect(() => {
    if (!confirm) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setConfirm(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirm]);

  const count = trash.length;
  const actions = count === 0 ? null : confirm === 'all' ? (
    <>
      <Button variant="ghost" size="sm" autoFocus onClick={() => setConfirm(null)}>Cancel</Button>
      <Button variant="danger" size="sm" onClick={() => purge()}>
        {count === 1 ? 'Delete 1 object for good' : `Delete ${count} objects for good`}
      </Button>
    </>
  ) : (
    <Button variant="secondary" size="sm" onClick={() => setConfirm('all')}>Empty trash</Button>
  );
  const crumb = (
    <>
      <span className="app-crumb-cur">Trash</span>
      {count > 0 && <span className="app-count"><Rolling value={count} /></span>}
    </>
  );

  return (
    <ViewShell label="Trash" heading="Trash" crumb={crumb} actions={actions}>
      <div className="ibx trash">
        <ListMotion order={trash.map((entry) => entry.id).join()} />
        {notice && (
          <p className="trash__notice" role="status">
            {notice.text}
            {notice.openId && (
              <Button variant="ghost" size="sm" onClick={() => openTarget({ kind: 'object', objectId: notice.openId! })}>Open</Button>
            )}
          </p>
        )}
        {count === 0 ? (
          <EmptyState size="page" icon={<Trash2 />} title="Trash is empty" hint={`What you delete stays here for ${TRASH_DAYS} days.`} />
        ) : (
          <>
            <p className="trash__hint">Deleted objects stay here for {TRASH_DAYS} days, then go for good.</p>
            <ul className="ibx-list" aria-label="Deleted objects">
              {trash.map((entry) => {
                const type = objectTypes.find((t) => t.id === entry.typeId);
                const color = asTypeColor(type?.color) ?? 'slate';
                const label = objectLabel(entry.title);
                return (
                  <li key={entry.id} data-move={entry.id} className="ibx-item">
                    <span className="ibx-item__ic" style={{ color: `var(--type-${color}-solid)`, background: `var(--type-${color}-soft)` }}>
                      {resolveTypeIcon(type?.icon ?? undefined)}
                    </span>
                    <span className="ibx-item__body">
                      <span className="ibx-item__t">{label}</span>
                      <span className="ibx-item__meta">{type ? `${type.name} · ` : ''}{deletedWhen(entry.deletedAt)}</span>
                    </span>
                    <span className="ibx-item__acts">
                      {confirm === entry.id ? (
                        <>
                          <Button variant="ghost" size="sm" autoFocus onClick={() => setConfirm(null)}>Cancel</Button>
                          <Button variant="danger" size="sm" onClick={() => purge([entry.id])}>Delete for good</Button>
                        </>
                      ) : (
                        <>
                          <Button variant="secondary" size="sm" aria-label={`Restore ${label}`} onClick={() => void restore(entry)}>Restore</Button>
                          <Button variant="ghost" size="sm" aria-label={`Delete ${label} for good`} onClick={() => setConfirm(entry.id)}>Delete for good…</Button>
                        </>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </ViewShell>
  );
}
