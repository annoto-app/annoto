import { useEffect, useLayoutEffect, useRef, useState, type InputHTMLAttributes, type ReactElement } from 'react';

interface Props extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'onBlur'> {
  label: string;
  value: string;
  /** The new text, trimmed, once the field is left or Enter is pressed. Not called when nothing changed. */
  onCommit: (value: string) => void;
  /** An emptied field is a value of its own; without it the old text comes back. */
  allowEmpty?: boolean;
  /** Esc was pressed, once the old text is back. */
  onCancel?: () => void;
}

/** Text that is edited where it stands: no box until it is pointed at. Enter keeps the change, Esc drops it. */
export function QuietField({ label, value, onCommit, allowEmpty = false, onCancel, className = '', ...rest }: Props): ReactElement {
  // What is typed. Once committed over `from` it stays on screen until the value changes, so the old text never flashes back.
  const [draft, setDraft] = useState<{ text: string; from?: string } | null>(null);
  if (draft?.from !== undefined && draft.from !== value) setDraft(null);
  const dropped = useRef(false);
  const text = draft ? draft.text : value;

  function commit(): void {
    const next = text.trim();
    const keep = !dropped.current && next !== value && (next !== '' || allowEmpty);
    const cancelled = dropped.current;
    dropped.current = false;
    setDraft(keep ? { text: next, from: value } : null);
    if (keep) onCommit(next);
    if (cancelled) onCancel?.();
  }

  // A shortcut can take the page away with the field still focused, and a field taken away gets no blur.
  const leave = useRef(commit);
  useLayoutEffect(() => { leave.current = commit; });
  useEffect(() => () => leave.current(), []);

  return (
    <input
      {...rest}
      className={`quiet-field ${className}`.trim()}
      aria-label={label}
      value={text}
      onChange={(e) => setDraft({ text: e.target.value })}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        dropped.current = e.key === 'Escape';
        e.currentTarget.blur();
      }}
    />
  );
}
