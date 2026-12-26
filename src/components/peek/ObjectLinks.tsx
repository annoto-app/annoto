import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { useWorkspaceSelector, useWorkspaceStoreApi } from '../../stores/WorkspaceContext';
import { useLayout, useNav } from '../../stores/NavContext';
import { docPlainText } from '../../lib/editor/doc';
import { PeekCard } from './PeekCard';
import { useLinkHover } from './useLinkHover';

const GAP_PX = 6;
const EDGE_PX = 8;
/** More than the card's four lines ever hold. */
const TEXT_CHARS = 400;
const MIDDLE = 1;

/**
 * What every link to an object does, wherever it is (ObjectChip's `objectId`): ⌘-click or a middle click opens it in a
 * new tab, and resting on one in a text or a property shows a card of what it leads to. Mount once.
 */
export function ObjectLinks(): ReactElement | null {
  const card = useRef<HTMLDivElement>(null);
  const { link, close } = useLinkHover(card);
  const store = useWorkspaceStoreApi();
  const { currentTarget, openTarget } = useNav();
  const { openInNewTab } = useLayout();
  const object = useWorkspaceSelector((s) => (link ? s.objects.find((o) => o.id === link.id) : undefined));
  // The text of the last link read; the card waits for it, so it does not grow under the pointer.
  const [read, setRead] = useState<{ id: string; text: string } | null>(null);
  const id = link?.id;

  useEffect(() => {
    if (!id) return;
    let gone = false;
    const show = (text: string) => { if (!gone) setRead({ id, text }); };
    store.getState().storedDocs([id])
      .then(([row]) => show(row ? docPlainText(row.doc).slice(0, TEXT_CHARS) : ''))
      .catch((e: unknown) => { console.warn('Annoto could not read a note to preview it.', e); show(''); });
    return () => { gone = true; };
  }, [id, store]);

  useEffect(() => {
    const newTab = (e: MouseEvent) => {
      const wants = e.type === 'auxclick' ? e.button === MIDDLE : e.metaKey || e.ctrlKey;
      const to = wants && e.target instanceof Element ? e.target.closest<HTMLElement>('[data-object]')?.dataset.object : undefined;
      if (!to) return;
      // Before the link's own click, which would open it here.
      e.preventDefault();
      e.stopPropagation();
      openInNewTab({ kind: 'object', objectId: to });
    };
    window.addEventListener('click', newTab, true);
    window.addEventListener('auxclick', newTab, true);
    return () => {
      window.removeEventListener('click', newTab, true);
      window.removeEventListener('auxclick', newTab, true);
    };
  }, [openInNewTab]);

  const here = currentTarget.kind === 'object' && currentTarget.objectId === id;
  const ready = !!link && !!object && !here && read?.id === id;

  // Under the link, or over it when there is no room; kept inside the window. It grows from the link.
  useLayoutEffect(() => {
    const el = card.current;
    if (!ready || !el) return;
    const at = link.el.getBoundingClientRect();
    const { width, height } = el.getBoundingClientRect();
    const fits = at.bottom + GAP_PX + height <= window.innerHeight - EDGE_PX;
    const top = fits ? at.bottom + GAP_PX : Math.max(EDGE_PX, at.top - GAP_PX - height);
    const left = Math.max(EDGE_PX, Math.min(at.left, window.innerWidth - width - EDGE_PX));
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
    el.dataset.side = fits ? 'bottom' : 'top';
    el.dataset.open = '';
  }, [ready, link]);

  if (!ready) return null;
  return createPortal(
    // Screen readers skip it: the link it repeats is what they are on.
    <div ref={card} className="peek" aria-hidden="true" data-object={object.id} onClick={() => { close(); openTarget({ kind: 'object', objectId: object.id }); }}>
      <PeekCard object={object} text={read?.text ?? ''} />
    </div>,
    document.body,
  );
}
