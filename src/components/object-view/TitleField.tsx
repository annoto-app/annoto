import { useEffect, useRef } from 'react';

interface Props {
  /** Which object this title belongs to: a fresh, untitled one gets the caret. */
  objectId: string;
  value: string;
  onCommit: (value: string) => void;
}

/**
 * The object title as a real, editable <h1> — gives the document a proper heading
 * for the accessibility outline (an <input> contributed none). Uncontrolled: the DOM
 * holds the live text while editing; we only re-seed it when `value` changes from the
 * outside (e.g. navigating to another object), so the caret never jumps mid-edit.
 */
export function TitleField({ objectId, value, onCommit }: Props) {
  const ref = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const node = ref.current;
    if (node && node.textContent !== value) node.textContent = value;
    syncEmpty(ref.current);
  }, [value]);

  // A new object opens ready to be named. Keyed on the object, not the text, so clearing
  // a title by hand never pulls the caret back.
  useEffect(() => {
    if (ref.current && ref.current.textContent === '') ref.current.focus();
  }, [objectId]);

  return (
    <h1
      ref={ref}
      className="object-title"
      contentEditable
      suppressContentEditableWarning
      aria-label="Title"
      data-placeholder="Untitled"
      onInput={(e) => syncEmpty(e.currentTarget)}
      onBlur={(e) => onCommit(e.currentTarget.textContent ?? '')}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          // Like the line break it replaces: the caret moves on to the body.
          const body = e.currentTarget.closest('.app-view')?.querySelector<HTMLElement>('.ProseMirror');
          if (body) body.focus();
          else e.currentTarget.blur();
        }
      }}
    />
  );
}

// `:empty` does not match once the browser injects a stray <br> on clear, so drive
// the placeholder off an explicit attribute reflecting the trimmed text content.
function syncEmpty(node: HTMLElement | null): void {
  if (node) node.toggleAttribute('data-empty', (node.textContent ?? '') === '');
}
