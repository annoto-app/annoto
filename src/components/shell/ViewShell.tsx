import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { useIsPhone } from '../../hooks/usePhone';
import { ChevronRight } from '../../lib/icons/ui';
import { still } from '../../lib/motion/motion';
import { PhoneBack } from '../phone/PhoneBack';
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
  /** On a phone, the title the page starts with, where it has none of its own. */
  heading?: ReactNode;
  /** On a phone, the page's name in the bar, where `title` is not it. */
  name?: string;
  /** Right-aligned topbar actions. */
  actions?: ReactNode;
  /** Center children in a fixed-width reading column (`.app-doc`). */
  doc?: boolean;
  /** Extra class on the `<main>` for per-view CSS hooks (e.g. "app-view--day"). */
  className?: string;
  children: ReactNode;
}

/** What a page starts with: once it has scrolled under a phone's bar, the bar shows the name. */
const PAGE_TITLE = '.app-heading, .object-header, h1';

/** Marks the page while its title is out of sight. Straight on the element: a scroll re-renders nothing. */
function useTitleAway(view: RefObject<HTMLElement | null>, scroller: RefObject<HTMLElement | null>, on: boolean): void {
  useEffect(() => {
    const el = scroller.current;
    if (!el || !on) return;
    const onScroll = () => {
      const title = el.querySelector(PAGE_TITLE);
      const bar = view.current?.querySelector('.app-topbar')?.getBoundingClientRect().bottom ?? 0;
      const away = el.scrollTop > 0 && (!title || title.getBoundingClientRect().bottom <= bar);
      view.current?.toggleAttribute('data-title-away', away);
    };
    onScroll();
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  });
}

/**
 * App view chrome — the kit's `.kit-view`: a fixed-height topbar (breadcrumb +
 * actions) above a flex-1 scroll region. `doc` centers content in a reading
 * column; full-width views (calendar, query board) leave it off.
 * On a phone the bar holds Back, the page's name and the actions; the title is large, at the top of the page.
 */
export function ViewShell({ label, crumb, title, titleInPage = false, heading, name, actions, doc = false, className, children }: Props) {
  const view = useRef<HTMLElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const phone = useIsPhone();
  useScrollMemory(scroller);
  useTitleAway(view, scroller, phone);
  const content = phone && heading ? <><h1 className="app-heading">{heading}</h1>{children}</> : children;
  return (
    <main ref={view} className={className ? `app-view ${className}` : 'app-view'} aria-label={label}>
      <div className="app-topbar">
        {phone ? (
          <>
            <PhoneBack />
            <span className="app-topbar__name" aria-hidden="true">{name ?? (typeof heading === 'string' ? heading : title ?? label)}</span>
          </>
        ) : (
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
        )}
        {actions ? <div className="app-topbar__actions">{actions}</div> : null}
      </div>
      {/* What changes place in a view slides (ui/ListMotion). */}
      <div className="app-scroll" ref={scroller} data-move-root="">
        {doc ? <div className="app-doc">{content}</div> : content}
      </div>
    </main>
  );
}
