import { useEffect, useState, type ReactElement } from 'react';
import { ChevronRight } from '../../lib/icons/ui';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useNav } from '../../stores/NavContext';
import type { MentionSource } from '../../stores/mentionActions';
import { ObjectRefChip } from '../object-chip/ObjectRefChip';
import { Button } from '../ui/Button';
import { Collapse } from '../ui/Collapse';

interface Props {
  objectId: string;
  /** The object's title: a rename looks again. */
  title: string;
}

/**
 * Under Linked references, folded: other notes that name this object in plain text, each with Link to
 * turn that mention into a link here. Not shown when no note does. Mount it with `key={objectId}`.
 */
export function UnlinkedMentions({ objectId, title }: Props): ReactElement | null {
  const getUnlinkedMentions = useWorkspaceSelector((s) => s.getUnlinkedMentions);
  const linkMention = useWorkspaceSelector((s) => s.linkMention);
  const { openTarget } = useNav();
  const [open, setOpen] = useState(false);
  const [sources, setSources] = useState<MentionSource[]>([]);
  /** Bumped after a Link: look again, the rest of that note's mentions moved. */
  const [linked, setLinked] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getUnlinkedMentions(objectId).then(
      (found) => { if (!cancelled) setSources(found); },
      (e: unknown) => console.warn('[annoto] could not look for unlinked mentions:', e),
    );
    return () => { cancelled = true; };
  }, [getUnlinkedMentions, objectId, title, linked]);

  const count = sources.reduce((n, s) => n + s.mentions.length, 0);
  if (count === 0) return null;

  const link = async (sourceId: string, occurrence: number) => {
    setBusy(true);
    try {
      await linkMention(sourceId, objectId, occurrence);
    } finally {
      setBusy(false);
      setLinked((n) => n + 1);
    }
  };

  return (
    <section aria-label="Unlinked mentions" className="linked-references unlinked-mentions">
      <h2>
        <button type="button" className="unlinked-mentions__toggle" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <ChevronRight size={14} aria-hidden="true" />
          Unlinked mentions
          <span className="app-count">{count}</span>
        </button>
      </h2>
      <Collapse open={open}>
        <ul className="unlinked-mentions__sources">
          {sources.map((s) => (
            <li key={s.sourceObjectId}>
              <ObjectRefChip objectId={s.sourceObjectId} variant="row" menu onSelect={(id) => openTarget({ kind: 'object', objectId: id })} />
              <ul className="unlinked-mentions__rows">
                {s.mentions.map((m) => {
                  const id = `mention-${s.sourceObjectId}-${m.occurrence}`;
                  return (
                    <li key={m.occurrence} className="unlinked-mentions__row">
                      <p id={id} className="snippet">{m.before}<mark>{m.match}</mark>{m.after}</p>
                      <Button variant="secondary" size="sm" aria-describedby={id} disabled={busy} onClick={() => void link(s.sourceObjectId, m.occurrence)}>
                        Link
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ul>
      </Collapse>
    </section>
  );
}
