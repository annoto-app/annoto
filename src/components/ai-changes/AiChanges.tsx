import { useMemo, useState, type ReactElement } from 'react';
import { Sparkles } from 'lucide-react';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useNav } from '../../stores/NavContext';
import type { AiChange } from '../../lib/db/AiChangeRepo';
import { ageText } from '../../lib/calendar/today';
import { objectLabel } from '../../lib/objectLabel';
import { useNow } from '../home/useNow';
import { ObjectRefChip } from '../object-chip/ObjectRefChip';
import { ObjectRefList } from '../object-chip/ObjectRefList';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { aiName, useUndoAiChange } from './useUndoAiChange';

/** Rows shown before "Show all". */
const SHOWN = 8;
/** How often "5 min ago" moves on. */
const AGO_TICK_MS = 30_000;

function did(change: AiChange): string {
  const who = aiName(change);
  switch (change.action) {
    case 'create': return `${who} made this page`;
    case 'replace': return `${who} rewrote it`;
    case 'append': return `${who} added to it`;
    case 'details': return `${who} changed its details`;
    case 'add_todo': return `${who} added the to-do “${change.detail ?? ''}”`;
    case 'edit_todo': return `${who} changed the to-do “${change.detail ?? ''}”`;
  }
}

/** Settings › AI: what connected AI clients changed in the notes, newest first, each with Undo. */
export function AiChanges({ changes }: { changes: AiChange[] | null }): ReactElement {
  const objects = useWorkspaceSelector((s) => s.objects);
  const { openTarget } = useNav();
  const undo = useUndoAiChange();
  const now = useNow(AGO_TICK_MS).getTime();
  const [all, setAll] = useState(false);

  // A page in the Trash has nothing to open or undo; restored, its changes are back in the list.
  const here = useMemo(() => {
    const titles = new Map(objects.map((o) => [o.id, o.title]));
    return (changes ?? []).filter((c) => titles.has(c.objectId)).map((c) => ({ change: c, title: objectLabel(titles.get(c.objectId)) }));
  }, [changes, objects]);

  return (
    <>
      <h3 className="settings__sub">Changes by your AI</h3>
      <p className="settings__text">
        What a connected AI wrote in your notes in the last 30 days. Undo takes one
        change back and keeps what you typed since; a page it made goes to the Trash.
      </p>
      {here.length ? (
        <>
          <ObjectRefList className="ai-changes" aria-label="Changes by your AI">
            {(all ? here : here.slice(0, SHOWN)).map(({ change, title }) => (
              <li key={change.id}>
                <ObjectRefChip objectId={change.objectId} variant="row" snippet={did(change)}
                  meta={`${ageText(Math.max(0, now - Date.parse(change.at)))} ago`}
                  onSelect={(objectId) => openTarget({ kind: 'object', objectId })}
                  // One button in both states, so focus stays on it once the change is undone.
                  actions={
                    <Button variant="secondary" size="sm" aria-disabled={change.undoneAt ? true : undefined}
                      aria-label={change.undoneAt ? `Undone: ${did(change)} (${title})` : `Undo: ${did(change)} (${title})`}
                      onClick={() => { if (!change.undoneAt) void undo(change); }}>
                      {change.undoneAt ? 'Undone' : 'Undo'}
                    </Button>
                  } />
              </li>
            ))}
          </ObjectRefList>
          {here.length > SHOWN && !all ? <Button variant="ghost" size="sm" onClick={() => setAll(true)}>{`Show all ${here.length}`}</Button> : null}
        </>
      ) : changes ? (
        <EmptyState framed icon={<Sparkles />} title="No changes yet" hint="When a connected AI writes in your notes, each change is listed here with Undo." />
      ) : null}
    </>
  );
}
