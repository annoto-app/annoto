import { useEffect, useState, type ReactElement } from 'react';
import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { useNav } from '../../stores/NavContext';
import { CollectionEmbed } from '../collection/CollectionEmbed';
import { Button } from '../ui/Button';
import { Select } from '../ui/Select';
import { EmptyState } from '../ui/EmptyState';
import { AlertTriangle } from 'lucide-react';
import { Search } from '../../lib/icons/ui';
import type { CollectionDef } from '../../lib/collections/types';

/**
 * Block-level NodeView for the `queryEmbed` node. `node.attrs.queryId` holds a
 * COLLECTION reference: a `collection_defs` id, or — for documents authored
 * before the collections unification — a legacy query id resolved via its `q:`
 * mirror def. Read-only inside the document (`contentEditable={false}`): a
 * collection picker when unset, otherwise the collection's first view rendered
 * live through the F1 engine ($self bound to the host object).
 */
export function QueryEmbedNodeView({ node, updateAttributes }: NodeViewProps): ReactElement {
  const collectionDefs = useWorkspaceSelector((s) => s.collectionDefs);
  const objects = useWorkspaceSelector((s) => s.objects);
  const getCollectionDef = useWorkspaceSelector((s) => s.getCollectionDef);
  const { openTarget, currentTarget } = useNav();

  const ref = (node.attrs.queryId as string | null) ?? null;
  // New picks store the def id directly; legacy embeds store a raw query id → `q:` mirror.
  const inState = ref
    ? collectionDefs.find((d) => d.id === ref) ?? collectionDefs.find((d) => d.id === 'q:' + ref) ?? null
    : null;
  // Owner-scoped (contextual) defs aren't in the `collectionDefs` slice — fetch by id.
  const [fetched, setFetched] = useState<CollectionDef | null>(null);
  // Distinguishes a genuine load FAILURE (DB/IO error) from a def that simply
  // resolved to null ("not found"). `retry` re-runs the effect after a failure.
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- clear stale fetch before the async load below
    if (!ref || inState) { setFetched(null); setLoadError(false); return; }
    let live = true;
    setLoadError(false);
    void Promise.all([getCollectionDef(ref), getCollectionDef('q:' + ref)])
      .then(([a, b]) => { if (live) setFetched(a ?? b); })
      .catch(() => { if (live) setLoadError(true); });
    return () => { live = false; };
  }, [ref, inState, getCollectionDef, retry]);
  const def = inState ?? fetched;

  // Host object for $self (the object whose document this embed lives in).
  const host = currentTarget?.kind === 'object'
    ? objects.find((o) => o.id === currentTarget.objectId) ?? null
    : null;
  const current = host ? { id: host.id, title: host.title } : null;

  // Pickable collections mirror the sidebar list (top-level, minus system builtins).
  const pickable = collectionDefs.filter((d) => d.id !== 'inbox' && d.id !== 'tasks');

  let body: ReactElement;
  if (!ref) {
    body = (
      <div className="query-embed">
        <p className="muted">Choose a collection to embed.</p>
        <Select
          size="sm"
          aria-label="Choose a collection"
          value=""
          onChange={(e) => {
            if (e.target.value) updateAttributes({ queryId: e.target.value });
          }}
        >
          <option value="">Choose a collection…</option>
          {pickable.map((d) => (
            <option key={d.id} value={d.id}>{d.name}</option>
          ))}
        </Select>
      </div>
    );
  } else if (loadError) {
    body = (
      <div className="query-embed">
        <p role="alert" className="query-embed-error">
          <AlertTriangle size={14} aria-hidden="true" />
          Couldn’t load this collection.
        </p>
        <div className="query-embed-error-actions">
          <Button variant="ghost" size="sm" onClick={() => setRetry((n) => n + 1)}>Retry</Button>
          <Button variant="ghost" size="sm" onClick={() => updateAttributes({ queryId: null })}>Change</Button>
        </div>
      </div>
    );
  } else if (!def) {
    body = (
      <div className="query-embed">
        <EmptyState framed icon={<Search />} title="Collection not found" hint="It may have been deleted. Pick another one to show here."
          action={<Button variant="secondary" size="sm" onClick={() => updateAttributes({ queryId: null })}>Change</Button>} />
      </div>
    );
  } else {
    body = (
      <div className="query-embed">
        <div className="query-embed-header">
          <button
            type="button"
            className="query-embed-name"
            aria-label={def.name}
            onClick={() => openTarget({ kind: 'collection', collectionId: def.id })}
          >
            <Search size={14} aria-hidden="true" /> {def.name}
          </button>
          <Button variant="ghost" size="sm" onClick={() => updateAttributes({ queryId: null })}>Change</Button>
        </div>
        <CollectionEmbed
          def={def}
          current={current}
          onNavigate={(id) => openTarget({ kind: 'object', objectId: id })}
        />
      </div>
    );
  }

  return (
    <NodeViewWrapper className="query-embed-nodeview" contentEditable={false}>
      {body}
    </NodeViewWrapper>
  );
}
