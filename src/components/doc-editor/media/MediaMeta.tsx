import type { FormEvent, ReactElement, ReactNode } from 'react';

interface Props {
  kind: 'image' | 'audio note' | 'recording';
  title: string;
  /** Left out → no description field. */
  caption?: string;
  onChange: (patch: { title?: string; caption?: string }) => void;
  /** Placeholder for the name, e.g. the file's own name. */
  fallbackName?: string;
  /** Right of the name (the audio note's time). */
  aside?: ReactNode;
  /** Between name and description (the audio note's waveform). */
  children?: ReactNode;
}

/** Grow the description with its text (field-sizing isn't in every WebKit yet). */
const autosize = (e: FormEvent<HTMLTextAreaElement>) => {
  const el = e.currentTarget;
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight}px`;
};

/** Inline-editable name + optional description under a media block. */
export function MediaMeta({ kind, title, caption, onChange, fallbackName, aside, children }: Props): ReactElement {
  return (
    <div className="media-meta">
      <div className="media-meta__head">
        <input
          className="media-meta__title"
          aria-label={`${kind} name`}
          value={title}
          placeholder={fallbackName || `Name this ${kind}`}
          onChange={(e) => onChange({ title: e.target.value })}
        />
        {aside}
      </div>
      {children}
      {caption !== undefined && <textarea
        className="media-meta__caption"
        aria-label={`${kind} description`}
        rows={1}
        value={caption}
        placeholder="Add a description…"
        onChange={(e) => onChange({ caption: e.target.value })}
        onInput={autosize}
        ref={(el) => { if (el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px`; } }}
      />}
    </div>
  );
}
