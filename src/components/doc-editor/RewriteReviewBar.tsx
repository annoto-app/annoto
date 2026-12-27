import { useEffect, useRef, useState, type ReactElement, type RefObject } from 'react';
import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { closeReview, rewriteReview, type RewriteReview } from '../../lib/editor/rewriteReview';
import { undoKeyHint } from '../toast/toastStore';
import { Button } from '../ui/Button';
import { Kbd } from '../ui/Kbd';

/** Space between the rewritten text and the bar. */
const GAP = 8;
/** Facts named before "and 2 more". */
const NAMED = 4;

function Facts({ label, facts }: { label: string; facts: string[] }): ReactElement | null {
  if (!facts.length) return null;
  const more = facts.length - NAMED;
  return <span>{label} <strong>{facts.slice(0, NAMED).join(', ')}</strong>{more > 0 ? ` and ${more} more` : ''}</span>;
}

function Summary({ review }: { review: RewriteReview }): ReactElement {
  if (review.unchanged) return <>Nothing to change</>;
  if (!review.leftOut.length && !review.added.length) return <>Rewritten</>;
  return <><Facts label="Left out" facts={review.leftOut} /> <Facts label="New" facts={review.added} /></>;
}

/**
 * Under a text just rewritten: which numbers and names went missing or appeared, with Undo, Again and Keep. The words
 * that changed are marked in the text itself (lib/editor/rewriteReview). It asks for nothing: writing on keeps the text
 * and closes it, as Esc does.
 */
export function RewriteReviewBar({ editor, container, onAgain }: { editor: Editor; container: RefObject<HTMLElement | null>; onAgain: () => void }): ReactElement {
  const review = useEditorState({ editor, selector: ({ editor: e }) => rewriteReview(e.state) });
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => { if (review) bar.current?.scrollIntoView?.({ block: 'nearest' }); }, [review]);

  // The text above moves when the window or an image in the note changes size: place the bar again.
  const [, setTick] = useState(0);
  const open = review !== null;
  useEffect(() => {
    if (!open || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(() => setTick((n) => n + 1));
    watch.observe(editor.view.dom);
    return () => watch.disconnect();
  }, [editor, open]);

  // Always in the page, so a screen reader hears it change; the bar shows the same words.
  const said = <p className="rewrite-review__said" role="status">{review ? <Summary review={review} /> : null}</p>;
  const wrap = container.current;
  if (!review || !wrap || !editor.isEditable) return said;
  const { bottom } = editor.view.coordsAtPos(review.to, -1);
  const text = editor.view.dom.getBoundingClientRect();
  const box = wrap.getBoundingClientRect();
  const keep = () => { closeReview(editor); editor.commands.focus(); };

  return (
    <>
    {said}
    <div ref={bar} className="rewrite-review" role="group" aria-label="The rewrite" style={{ left: text.left - box.left, top: bottom - box.top + GAP }}
      // mousedown keeps the caret in the note
      onMouseDown={(e) => e.preventDefault()}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); keep(); } }}>
      <p className="rewrite-review__what" aria-hidden="true"><Summary review={review} /></p>
      {review.unchanged ? null : (
        <Button variant="ghost" size="sm" onClick={() => editor.chain().undo().focus().run()} trailingIcon={<Kbd size="sm" aria-hidden="true">{undoKeyHint()}</Kbd>}>Undo</Button>
      )}
      <Button variant="ghost" size="sm" onClick={onAgain}>Again</Button>
      <Button variant="secondary" size="sm" onClick={keep}>{review.unchanged ? 'Close' : 'Keep'}</Button>
    </div>
    </>
  );
}
