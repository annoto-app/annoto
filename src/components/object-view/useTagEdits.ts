import { useRef } from 'react';
import { useWorkspaceStoreApi } from '../../stores/WorkspaceContext';
import { sameTagName, tagQuery } from '../../lib/tags/suggest';
import type { Tag } from '../../types/domain';
import { undoToast } from '../home/undoToast';
import { showToast } from '../toast/toastStore';

const failed = (text: string) => showToast({ key: 'tag-failed', tone: 'error', duration: null, text });

/** Adding and removing an object's tags from its bar: one after the other, each failure said. */
export function useTagEdits(objectId: string | null) {
  const ws = useWorkspaceStoreApi();
  // Writes queue, so a pasted list cannot make the same new tag twice.
  const queue = useRef<Promise<void>>(Promise.resolve());

  async function addOne(id: string, name: string): Promise<void> {
    const same = ws.getState().tags.find((t) => sameTagName(t.name, name));
    await ws.getState().addTag(id, same?.name ?? name);
    if (ws.getState().error) failed(`#${name} couldn't be added`);
  }

  const run = (write: () => Promise<void>) => {
    queue.current = queue.current.then(write);
  };

  const add = (typed: string[]) => {
    for (const name of typed.map(tagQuery).filter(Boolean)) if (objectId) run(() => addOne(objectId, name));
  };

  const remove = (tag: Tag) => {
    if (!objectId) return;
    run(async () => {
      await ws.getState().removeTag(objectId, tag.id);
      if (ws.getState().error) failed(`#${tag.name} couldn't be removed`);
      else undoToast(`Removed #${tag.name}`, () => run(() => addOne(objectId, tag.name)));
    });
  };

  return { add, remove };
}
