import { Link2 } from '../../lib/icons/ui';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useObjectViewData } from '../../stores/ViewDataContext';
import { useNav } from '../../stores/NavContext';
import { ObjectRefChip } from '../object-chip/ObjectRefChip';
import { ObjectRefList } from '../object-chip/ObjectRefList';

interface MergedReference {
  sourceObjectId: string;
  /** Backlink snippet, when this source links the target via the document body. */
  snippet: string | null;
  /** Relation property ids this source points at the target through. */
  relationPropertyIds: string[];
}

/** The section's id: the top bar's count goes down to it. */
export const LINKED_REFERENCES_ID = 'linked-references';

/** Under a note, the objects that link to it; left out when none does. */
export function LinkedReferences() {
  const { backlinks, incomingRelations: incoming } = useObjectViewData();
  const objects = useWorkspaceSelector((s) => s.objects);
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const { openTarget } = useNav();

  function propertyName(sourceObjectId: string, sourcePropertyId: string): string {
    const src = objects.find((o) => o.id === sourceObjectId);
    const type = src ? objectTypes.find((t) => t.id === src.typeId) : undefined;
    return type?.properties.find((d) => d.id === sourcePropertyId)?.name ?? sourcePropertyId;
  }

  // Merge backlinks + incoming relations into ONE row per source object so a
  // source that reaches the target through several paths (multiple wikilinks,
  // a wikilink AND a relation property) appears exactly once — see GH #3.
  // Backlinks come first; their order (by title) is preserved.
  const merged: MergedReference[] = [];
  const byId = new Map<string, MergedReference>();
  for (const b of backlinks) {
    const row: MergedReference = { sourceObjectId: b.sourceObjectId, snippet: b.snippet, relationPropertyIds: [] };
    byId.set(b.sourceObjectId, row);
    merged.push(row);
  }
  for (const r of incoming) {
    const existing = byId.get(r.sourceObjectId);
    if (existing) {
      if (!existing.relationPropertyIds.includes(r.sourcePropertyId)) {
        existing.relationPropertyIds.push(r.sourcePropertyId);
      }
      continue;
    }
    const row: MergedReference = {
      sourceObjectId: r.sourceObjectId,
      snippet: null,
      relationPropertyIds: [r.sourcePropertyId],
    };
    byId.set(r.sourceObjectId, row);
    merged.push(row);
  }

  if (merged.length === 0) return null; // no empty footer under every note
  return (
    <section id={LINKED_REFERENCES_ID} tabIndex={-1} aria-label="Linked references" className="linked-references">
      <h2>
        <Link2 size={14} aria-hidden="true" />
        Linked references
        <span className="app-count">{merged.length}</span>
      </h2>
      <ObjectRefList>
        {merged.map((m) => {
          const linkedAs = m.relationPropertyIds.length > 0
            ? `Linked as ${m.relationPropertyIds.map((pid) => propertyName(m.sourceObjectId, pid)).join(', ')}`
            : null;
          return (
            <li key={m.sourceObjectId}>
              <ObjectRefChip
                objectId={m.sourceObjectId}
                variant="row"
                menu
                snippet={[m.snippet, linkedAs].filter(Boolean).join(' · ') || undefined}
                onSelect={(id) => openTarget({ kind: 'object', objectId: id })}
              />
            </li>
          );
        })}
      </ObjectRefList>
    </section>
  );
}
