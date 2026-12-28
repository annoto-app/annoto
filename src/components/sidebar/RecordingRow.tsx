import type { ReactElement } from 'react';
import { formatDuration } from '../../lib/media/media';
import { useListenSelector } from '../../stores/ListenContext';
import { useNav } from '../../stores/NavContext';
import { useNow } from '../home/useNow';
import { SidebarItem } from '../ui/SidebarItem';

/** A recording runs from any view: its sign stays here until it stops (meeting recording spec §4.2). */
export function RecordingRow(): ReactElement | null {
  const noteId = useListenSelector((s) => (s.status === 'idle' ? null : s.noteId));
  return noteId ? <Running noteId={noteId} /> : null;
}

/** With how long it has run; re-renders only itself, once a second. */
function Running({ noteId }: { noteId: string }): ReactElement {
  const title = useListenSelector((s) => s.noteTitle);
  const since = useListenSelector((s) => s.startedAt);
  const { openTarget } = useNav();
  const now = useNow(1000);
  const elapsed = since ? formatDuration((now.getTime() - Date.parse(since)) / 1000) : undefined;
  return <SidebarItem icon={<span className="rec__dot" aria-hidden="true" />} label={`Recording · ${title || 'Meeting'}`} count={elapsed} onClick={() => openTarget({ kind: 'object', objectId: noteId })} />;
}
