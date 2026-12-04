// "Copy link" (⌘L, #27): a link to an object as the clipboard carries it. Pasted into a note it is a live link chip
// (the HTML is WikiLinkNode's own); anywhere else it reads as a [[wikilink]].
// ponytail: no annoto:// deep link yet: the scheme needs the Tauri deep-link plugin on every platform and its own
// route for the web build (#27 stays open for it).
import { objectLabel } from '../objectLabel';

export interface ObjectLinkClip {
  text: string;
  html: string;
}

const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (s: string): string => s.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);

export function objectLink(id: string, title: string): ObjectLinkClip {
  const label = objectLabel(title);
  return {
    text: `[[${label}]]`,
    html: `<span data-wikilink="" data-target-id="${escapeHtml(id)}" class="wikilink">${escapeHtml(label)}</span>`,
  };
}

/** Puts the link on the clipboard: rich where the platform allows it, plain text otherwise. */
export async function copyObjectLink(
  id: string,
  title: string,
  clipboard: Clipboard = navigator.clipboard,
  Item: typeof ClipboardItem | undefined = globalThis.ClipboardItem,
): Promise<void> {
  const { text, html } = objectLink(id, title);
  if (!Item || !clipboard.write) {
    await clipboard.writeText(text);
    return;
  }
  await clipboard.write([new Item({
    'text/plain': new Blob([text], { type: 'text/plain' }),
    'text/html': new Blob([html], { type: 'text/html' }),
  })]);
}
