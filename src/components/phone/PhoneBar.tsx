import { useEffect, useEffectEvent, type ReactElement, type ReactNode } from 'react';
import { LibraryBig } from 'lucide-react';
import { useToday } from '../../hooks/useToday';
import { DayGlyph } from '../../lib/icons/DayGlyph';
import { DsIcon } from '../../lib/icons/DsIcon';
import { still } from '../../lib/motion/motion';
import { usePlaces } from '../../stores/NavContext';
import type { Place } from '../../stores/phoneNav';
import { useWorkspaceStoreApi } from '../../stores/WorkspaceContext';
import { isThere } from '../../stores/isThere';

const ICON_PX = 24;

const toTop = () => document.querySelector('.app-pane .app-scroll')?.scrollTo({ top: 0, behavior: still() ? 'auto' : 'smooth' });

/** The bottom of the screen on a phone: the four places, search, and beside them what adds something new. */
export function PhoneBar({ onNew, onSearch, onBack }: { onNew: () => void; onSearch: () => void; onBack: () => void }): ReactElement {
  const store = useWorkspaceStoreApi();
  const { place, root, page, openPlace, keepHistory } = usePlaces();
  const today = useToday();
  const back = useEffectEvent(onBack);
  useEffect(() => keepHistory(() => back()), [keepHistory]);

  // A page that opens takes the focus, so a screen reader reads it and not the place it was opened from. A field that
  // the page focuses itself keeps it.
  useEffect(() => {
    const view = document.querySelector<HTMLElement>('.app-pane .app-view');
    if (!view || view.contains(document.activeElement)) return;
    view.tabIndex = -1;
    view.focus({ preventScroll: true });
  }, [page]);

  const item = (to: Place, label: string, icon: ReactNode) => (
    <button key={to} type="button" className="phone-bar__item" aria-current={place === to ? 'page' : undefined}
      onClick={() => (place === to && root ? toTop() : openPlace(to, (t) => isThere(store.getState(), t)))}>
      {icon}
      <span>{label}</span>
    </button>
  );
  return (
    <div className="phone-bar">
      <nav className="phone-bar__places" aria-label="Places">
        {item('home', 'Home', <DsIcon name="Home" size={ICON_PX} />)}
        {item('today', 'Today', <DayGlyph day={Number(today.slice(8))} size={ICON_PX} />)}
        {item('tasks', 'Tasks', <DsIcon name="CheckSq" size={ICON_PX} />)}
        {item('browse', 'Browse', <LibraryBig size={ICON_PX} />)}
        <button type="button" className="phone-bar__item" aria-haspopup="dialog" onClick={onSearch}>
          <DsIcon name="Search" size={ICON_PX} />
          <span>Search</span>
        </button>
      </nav>
      <button type="button" className="phone-bar__new" aria-label="New" onClick={onNew}><DsIcon name="Plus" size={ICON_PX} /></button>
    </div>
  );
}
