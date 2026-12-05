import React from 'react';

export interface EmptyStateProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  /** A glyph from `lib/icons/ui` or Lucide; the empty state sizes it. */
  icon: React.ReactNode;
  /** One line, sentence case, no period ("No backlinks yet"). */
  title: React.ReactNode;
  /** One short sentence on how this fills up, with its period. */
  hint?: React.ReactNode;
  /** One button, or two side by side (the first is the main one). */
  action?: React.ReactNode;
  /** `page` centres it in a whole view (Trash, a collection); `section` sits in a list or a tab. @default "section" */
  size?: 'page' | 'section';
  /** A dashed frame: a place still to fill (an empty media block, a Home section to set up). */
  framed?: boolean;
  /** `success` for a list emptied on purpose (Inbox zero). */
  tone?: 'neutral' | 'success';
  ref?: React.Ref<HTMLDivElement>;
}

if (typeof document !== 'undefined' && !document.getElementById('annoto-empty-css')) {
  const s = document.createElement('style');
  s.id = 'annoto-empty-css';
  s.textContent = `
.an-empty { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2) var(--space-3); min-width: 0; padding: var(--space-2) 0; color: var(--text-secondary); }
.an-empty__ic { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; border-radius: var(--radius-md); background: var(--surface-sunken); color: var(--text-tertiary); }
.an-empty__ic svg { width: 16px; height: 16px; }
.an-empty__body { flex: 1 1 240px; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.an-empty__title { font: var(--type-ui-medium); color: var(--text-primary); }
.an-empty__hint { max-width: 60ch; font: var(--type-caption); color: var(--text-tertiary); text-wrap: pretty; }
.an-empty__action { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); margin-left: auto; }
.an-empty--framed { padding: var(--space-3) var(--space-4); border: 1px dashed var(--border-default); border-radius: var(--radius-lg); }
.an-empty--page { flex-direction: column; flex-wrap: nowrap; gap: 6px; padding: 72px var(--space-4) var(--space-8); text-align: center; }
.an-empty--page .an-empty__ic { width: 44px; height: 44px; margin-bottom: 6px; border-radius: var(--radius-round); }
.an-empty--page .an-empty__ic svg { width: 20px; height: 20px; }
.an-empty--page .an-empty__body { flex: none; align-items: center; gap: 6px; }
.an-empty--page .an-empty__title { font: var(--weight-semibold) var(--text-lg)/var(--leading-snug) var(--font-display); letter-spacing: var(--tracking-snug); }
.an-empty--page .an-empty__hint { max-width: 36ch; font: var(--type-ui); }
.an-empty--page .an-empty__action { justify-content: center; margin: var(--space-2) 0 0; }
.an-empty--success .an-empty__ic { background: var(--status-success-soft); color: var(--status-success); }
`;
  document.head.appendChild(s);
}

/**
 * What a list, tab or view says while it has nothing in it: an icon, one line, an optional hint on how
 * it fills up and an optional action. Every empty place in the app wears this, so they all read alike.
 */
export function EmptyState({ icon, title, hint, action, size = 'section', framed = false, tone = 'neutral', className = '', ...rest }: EmptyStateProps): React.ReactElement {
  const cls = ['an-empty', size === 'page' ? 'an-empty--page' : '', framed ? 'an-empty--framed' : '', tone === 'success' ? 'an-empty--success' : '', className].filter(Boolean).join(' ');
  return (
    <div className={cls} {...rest}>
      <span className="an-empty__ic" aria-hidden="true">{icon}</span>
      <div className="an-empty__body">
        {/* divs, not p: the editor's paragraph margins would reach in when this sits in a note's block */}
        <div className="an-empty__title">{title}</div>
        {hint ? <div className="an-empty__hint">{hint}</div> : null}
      </div>
      {action ? <div className="an-empty__action">{action}</div> : null}
    </div>
  );
}
