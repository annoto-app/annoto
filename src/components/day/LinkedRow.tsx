import { useMemo } from 'react';
import type { Backlink } from '../../types/domain';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { asTypeColor } from '../../lib/typeColor';
import { resolveTypeIcon } from '../../lib/icons/typeIcon';
import { Link2 } from '../../lib/icons/ui';
import type { CSSProperties, ReactNode } from 'react';
import { objectLabel } from '../../lib/objectLabel';

/** One citing phrase + the heading it sits under in the source note. */
interface Mention {
  text: string;
  section: string | null;
}

interface Props {
  /** Inbound references to the daily note (each: sourceObjectId + snippet). */
  backlinks: Backlink[];
  onSelect: (id: string) => void;
}

/**
 * "Referenced in this note" — the daily note's backlinks presented as CONTEXT:
 * every object cited in the note, grouped, with the exact phrase(s) where it
 * appears and the mention highlighted. The value is memory + orientation —
 * "why did I write this, what am I following" — NOT invented status.
 *
 * This REPLACES both old stacked sections ("On this day" + "Mentions").
 * Dated-today objects ("On this day") are a different relationship (no "why I
 * mentioned it" context) and live in TodayAgenda, not here.
 *
 * Data used: `data.backlinks` from useViewData — the same data the old DayView
 * already rendered (`b.sourceObjectId`, `b.snippet`), grouped by source object
 * with the object's title highlighted inside the snippet (case-insensitive,
 * first occurrence, best-effort: an unmatched snippet renders plain), and
 * labelled with the section (heading) it sits under in the source note.
 *
 * Renders nothing when the note references nothing.
 */
export function LinkedRow({ backlinks, onSelect }: Props): React.ReactElement | null {
  const objects = useWorkspaceSelector((s) => s.objects);
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);

  // One group per citing object. Links are unique per (source, target), so a
  // source arrives as ONE row carrying every citing phrase in `snippets` —
  // grouping means flattening those phrases, tolerating duplicate rows.
  const groups = useMemo(() => {
    const order: string[] = [];
    const bySource = new Map<string, Mention[]>();
    for (const b of backlinks) {
      if (!bySource.has(b.sourceObjectId)) { bySource.set(b.sourceObjectId, []); order.push(b.sourceObjectId); }
      const phrases = b.snippets?.length ? b.snippets : [b.snippet];
      bySource.get(b.sourceObjectId)!.push(...phrases.map((text, i) => ({ text, section: b.sections?.[i] ?? null })));
    }
    return order.map((id) => ({ id, mentions: bySource.get(id)! }));
  }, [backlinks]);

  if (groups.length === 0) return null;

  return (
    <section className="app-refs" aria-label="Referenced in this note">
      <div className="app-refs__head">
        <span className="app-refs__lbl"><Link2 size={13} aria-hidden="true" /> Referenced in this note</span>
        <span className="app-count">{groups.length}</span>
      </div>

      {groups.map(({ id, mentions }) => {
        const obj = objects.find((o) => o.id === id);
        const type = obj ? objectTypes.find((t) => t.id === obj.typeId) : undefined;
        const color = asTypeColor(type?.color) ?? 'slate';
        const title = objectLabel(obj?.title);
        const style = { '--_s': `var(--type-${color}-solid)`, '--_b': `var(--type-${color}-soft)` } as CSSProperties;

        return (
          <div className="app-cite" key={id} style={style}>
            <button className="app-cite__obj" onClick={() => onSelect(id)}>
              <span className="app-cite__ic" aria-hidden="true">{resolveTypeIcon(type?.icon)}</span>
              <span className="app-cite__name">{title}</span>
              {type?.name && <span className="app-cite__typ">{type.name}</span>}
              {mentions.length > 1 && <span className="app-cite__n">{mentions.length}×</span>}
            </button>
            <div className="app-cite__quotes">
              {mentions.map((m, j) => (
                <button className="app-q" key={j} onClick={() => onSelect(id)}>
                  {m.section && <span className="app-q__where">{m.section}</span>}
                  <span className="app-q__text">{highlight(m.text, title)}</span>
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </section>
  );
}

/** Wrap the first case-insensitive occurrence of `term` in the snippet in a <mark>. */
function highlight(snippet: string, term: string): ReactNode {
  if (!term) return snippet;
  const i = snippet.toLowerCase().indexOf(term.toLowerCase());
  if (i < 0) return snippet;
  return (
    <>
      {snippet.slice(0, i)}
      <mark className="app-q__mark">{snippet.slice(i, i + term.length)}</mark>
      {snippet.slice(i + term.length)}
    </>
  );
}
