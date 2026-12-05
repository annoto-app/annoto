// After a pull applied rows (spec §11, step 4): the store slices read from the database again, in the order the
// boot loads them (the inbox and tasks read the objects and types loaded before them). The open editor of a note
// whose doc changed reloads too (docReplacedVersion + docReplacedIds); an edit typed inside its 300 ms debounce
// merges with the pulled doc when it saves (useWorkspaceStore saveDoc's base), so it is never lost.
import type { WorkspaceStore } from '../../stores/useWorkspaceStore';
import type { FeedStore } from '../../stores/useFeedStore';

export async function reloadAfterSync(
  workspace: WorkspaceStore,
  feed: FeedStore,
  { changedDocIds = [] }: { changedDocIds?: string[] } = {},
): Promise<void> {
  const s = workspace.getState();
  await s.loadObjects();
  await s.loadObjectTypes();
  await s.loadTags();
  await s.loadHabitCheckins();
  await s.loadCollectionDefs();
  await s.loadTasks();
  await s.loadInbox();
  await s.loadTrash();
  await feed.getState().load();
  if (changedDocIds.length) {
    workspace.setState((st) => ({ docReplacedVersion: st.docReplacedVersion + 1, docReplacedIds: changedDocIds }));
  }
}
