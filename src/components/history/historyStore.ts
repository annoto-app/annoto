import { create } from 'zustand';

interface VersionHistoryState {
  /** The note whose history is open; null when closed. */
  objectId: string | null;
}

/** Opened from the note's More menu and from ⌘K; one at a time, over the whole window. */
export const useVersionHistory = create<VersionHistoryState>(() => ({ objectId: null }));

export const openVersionHistory = (objectId: string): void => useVersionHistory.setState({ objectId });
export const closeVersionHistory = (): void => useVersionHistory.setState({ objectId: null });
