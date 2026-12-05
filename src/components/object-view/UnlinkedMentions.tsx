import { useCallback, useEffect, useState, type ReactElement } from 'react';
import { ChevronRight } from '../../lib/icons/ui';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useNav } from '../../stores/NavContext';
import type { MentionPick, MentionSource } from '../../stores/mentionActions';
import { mentionKey, type UnlinkedMention } from '../../lib/editor/mentions';
import { objectLabel } from '../../lib/objectLabel';
import { showToast } from '../toast/toastStore';
import { Button } from '../ui/Button';
import { Collapse } from '../ui/Collapse';
import { MentionSourceGroup } from './MentionSourceGroup';

interface Props {
  objectId: string;
  /** The object's title: a rename looks again. */
  title: string;
}

/** Notes shown before "Show more". */
const SHOWN_SOURCES = 5;

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/**
 * Under Linked references, folded: other notes that name this object in plain text, surest first, each note's lines
 * under it. Link turns a line into a link here, Link all a note's or every one (one Undo); Ignore keeps a line or a
 * note out, on this device. Not shown when no note does. Mount it with `key={objectId}`.
 */
export function UnlinkedMentions({ objectId, title }: Props): ReactElement | null {
  const getUnlinkedMentions = useWorkspaceSelector((s) => s.getUnlinkedMentions);
  const linkMentions = useWorkspaceSelector((s) => s.linkMentions);
  const ignoreMention = useWorkspaceSelector((s) => s.ignoreMention);
  const objects = useWorkspaceSelector((s) => s.objects);
  const { openTarget } = useNav();
  const [open, setOpen] = useState(false);
  const [sources, setSources] = useState<MentionSource[]>([]);
  const [showAll, setShowAll] = useState(false);
  /** Bumped after a Link, an Ignore or their Undo: look again. */
  const [version, setVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(() => setVersion((n) => n + 1), []);

  useEffect(() => {
    let cancelled = false;
    getUnlinkedMentions(objectId).then(
      (found) => { if (!cancelled) setSources(found); },
      (e: unknown) => console.warn('[annoto] could not look for unlinked mentions:', e),
    );
    return () => { cancelled = true; };
  }, [getUnlinkedMentions, objectId, title, version]);

  const count = sources.reduce((n, s) => n + s.mentions.reduce((k, m) => k + m.occurrences.length, 0), 0);
  if (count === 0) return null;

  const label = (id: string) => objectLabel(objects.find((o) => o.id === id)?.title);
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch (e) {
      console.warn('[annoto] unlinked mentions:', e);
      showToast({ key: 'mentions', tone: 'error', text: 'Couldn’t change that mention. Try again.' });
    } finally {
      setBusy(false);
      refresh();
    }
  };

  const link = (picks: MentionPick[]) => run(async () => {
    const n = picks.reduce((k, p) => k + p.occurrences.length, 0);
    const undo = await linkMentions(objectId, picks);
    if (!undo) return;
    showToast({ key: 'mentions', tone: 'done', text: n === 1 ? 'Linked' : `Linked ${plural(n, 'mention', 'mentions')}`, action: { label: 'Undo', run: () => void undo().then(refresh) } });
  });

  const ignore = (sourceId: string, mention: UnlinkedMention | null) => run(async () => {
    const undo = await ignoreMention(objectId, { sourceId, snippet: mention ? mentionKey(mention) : null });
    showToast({ key: 'mentions', tone: 'done', text: mention ? 'Mention ignored' : `${label(sourceId)} ignored`, action: { label: 'Undo', run: () => void undo().then(refresh) } });
  });

  const shown = showAll ? sources : sources.slice(0, SHOWN_SOURCES);
  const allPicks = sources.map((s) => ({ sourceId: s.sourceObjectId, occurrences: s.mentions.flatMap((m) => m.occurrences) }));

  return (
    <section aria-label="Unlinked mentions" className="linked-references unlinked-mentions">
      <div className="unlinked-mentions__head">
        <h2>
          <button type="button" className="unlinked-mentions__toggle" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            <ChevronRight size={14} aria-hidden="true" />
            Unlinked mentions
            <span className="app-count">{count}</span>
          </button>
        </h2>
        {open && count > 1 && (
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => void link(allPicks)}>Link all</Button>
        )}
      </div>
      <Collapse open={open}>
        <ul className="unlinked-mentions__sources">
          {shown.map((s) => (
            <MentionSourceGroup
              key={s.sourceObjectId}
              source={s}
              label={label(s.sourceObjectId)}
              busy={busy}
              onOpen={(id) => openTarget({ kind: 'object', objectId: id })}
              onLink={(occurrences) => void link([{ sourceId: s.sourceObjectId, occurrences }])}
              onIgnore={(m) => void ignore(s.sourceObjectId, m)}
            />
          ))}
        </ul>
        {sources.length > SHOWN_SOURCES && !showAll && (
          <button type="button" className="mention-source__more" onClick={() => setShowAll(true)}>
            Show {plural(sources.length - SHOWN_SOURCES, 'more note', 'more notes')}
          </button>
        )}
      </Collapse>
    </section>
  );
}
