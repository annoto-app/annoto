import { useRef, type ReactNode } from 'react';
import { ChevronRight } from '../../lib/icons/ui';
import { still } from '../../lib/motion/motion';
import { useScrollMemory } from './useScrollMemory';

interface Props {
  /** Landmark aria-label for the `<main>` (e.g. "Object", "Calendar"). */
  label: string;
  /** Leading breadcrumb node (usually a type tag). */
  crumb?: ReactNode;
  /** Current-page breadcrumb segment (object title, date, …). */
  title?: ReactNode;
  /** The page starts with this same title (`.object-header`): the bar shows it only once that one has scrolled away. */
  titleInPage?: boolean;
  /** Right-aligned topbar actions. */
  actions?: ReactNode;
  /** Center children in a fixed-width reading column (`.app-doc`). */
  doc?: boolean;
  /** Extra class on the `<main>` for per-view CSS hooks (e.g. "app-view--day"). */
  className?: string;
  children: ReactNode;
}

/**
 * App view chrome — the kit's `.kit-view`: a fixed-height topbar (breadcrumb +
 * actions) above a flex-1 scroll region. `doc` centers content in a reading
 * column; full-width views (calendar, query board) leave it off.
 */
export function ViewShell({ label, crumb, title, titleInPage = false, actions, doc = false, className, children }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  useScrollMemory(scroller);
  return (
    <main className={className ? `app-view ${className}` : 'app-view'} aria-label={label}>
      <div className="app-topbar">
        <div className="app-crumbs">
          {crumb}
          {crumb && title ? <ChevronRight size={14} className="app-crumb-sep" aria-hidden="true" /> : null}
          {!title ? null : titleInPage ? (
            <button type="button" className="app-crumb-cur app-crumb-up" data-tooltip="Back to the top"
              onClick={() => scroller.current?.scrollTo({ top: 0, behavior: still() ? 'auto' : 'smooth' })}>
              {title}
            </button>
          ) : <span className="app-crumb-cur">{title}</span>}
        </div>
        {actions ? <div className="app-topbar__actions">{actions}</div> : null}
      </div>
      {/* What changes place in a view slides (ui/ListMotion). */}
      <div className="app-scroll" ref={scroller} data-move-root="">
        {doc ? <div className="app-doc">{children}</div> : children}
      </div>
    </main>
  );
}
