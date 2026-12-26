import { runToastAction, showToast, undoKeyHint, useToasts } from '../toast/toastStore';

/** The Home's and the Calendar's one Undo: a new Done, Snooze or move takes the place of the last. */
const HOME_UNDO = 'home-done';
const UNDO_MS = 5_000;

/** Says what was just done there, with Undo (⌘Z) for a few seconds. */
export function undoToast(text: string, undo: () => void, onClose?: () => void): string {
  return showToast({ key: HOME_UNDO, tone: 'done', text, duration: UNDO_MS, action: { label: 'Undo', hint: undoKeyHint(), run: undo }, onClose });
}

/** ⌘Z there: takes back what its Undo shows; false when none shows. */
export function runHomeUndo(): boolean {
  const toast = useToasts.getState().toasts.find((t) => t.key === HOME_UNDO);
  return toast ? runToastAction(toast.id) : false;
}
