import { isTyping } from '../keymap/isTyping';

/**
 * A file or a link let go where nothing takes it: the browser would open it in place of Annoto. Refused at the window,
 * after everything that does take drops (a note, the Inbox) has had its turn.
 */
export function guardDrops(win: Window = window): () => void {
  const guard = (e: DragEvent) => {
    const types = e.dataTransfer?.types ?? [];
    const opens = types.includes('Files') || (types.includes('text/uri-list') && !isTyping(e.target));
    if (e.defaultPrevented || !e.dataTransfer || !opens) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'none';
  };
  win.addEventListener('dragover', guard);
  win.addEventListener('drop', guard);
  return () => {
    win.removeEventListener('dragover', guard);
    win.removeEventListener('drop', guard);
  };
}
