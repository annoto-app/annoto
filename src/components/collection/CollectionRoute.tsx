import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { ViewShell } from '../shell/ViewShell';
import { CollectionDefView } from './CollectionDefView';
import { EmptyState } from '../ui/EmptyState';
import { SearchX } from 'lucide-react';

interface CollectionRouteProps {
  /** Collection-def id to render (e.g. 'inbox', 'tasks', 'q:<queryId>'). */
  defId: string;
}

/** Resolves a collection-def id from the store and renders the unified view. */
export function CollectionRoute({ defId }: CollectionRouteProps): React.ReactElement {
  const def = useWorkspaceSelector((s) => s.collectionDefs.find((d) => d.id === defId));
  if (!def) {
    return (
      <ViewShell label="Collection" title="Not found">
        <EmptyState size="page" icon={<SearchX />} title="Collection not found" hint="It may have been deleted." />
      </ViewShell>
    );
  }
  return <CollectionDefView def={def} />;
}
