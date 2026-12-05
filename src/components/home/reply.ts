import type { FeedItem } from '../../lib/feed/types';
import { noteOf } from '../../lib/home/promises';

/** How the person opens what an item came from: R, and ↗ on its row. */
export interface Openers {
  openExternal(url: string): void;
  openNote(noteId: string): void;
}

/** The thread in its app, or the note a promise was found in; null when there is neither. */
export function replyFor(item: FeedItem, open: Openers): (() => void) | null {
  const noteId = noteOf(item);
  if (noteId) return () => open.openNote(noteId);
  return item.url ? () => open.openExternal(item.url!) : null;
}
