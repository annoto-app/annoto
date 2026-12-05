import { useId, useRef, useState, type ReactElement } from 'react';
import { useFocusTrap } from '../../hooks/useFocusTrap';
import { isMac, useKeymap } from '../../lib/keymap/keymap';
import { filterSheet, shortcutSheet, type SheetRow } from '../../lib/keymap/shortcuts';
import { Search, X } from '../../lib/icons/ui';
import { useIsWebBuild } from '../../stores/syncController';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';

interface Props {
  onClose: () => void;
  /** Settings › Keyboard, where the changeable ones change. */
  onOpenSettings: () => void;
}

function Keys({ row }: { row: SheetRow }): ReactElement {
  return (
    <span className="shortcut-sheet__keys">
      {row.keys.map((caps, i) => (
        <span key={caps.join()} className="hotkey hotkey--static">
          {i > 0 ? <span className="hotkey__or">or</span> : null}
          {caps.map((k) => <kbd key={k}>{k}</kbd>)}
        </span>
      ))}
    </span>
  );
}

/** Every shortcut (⌘/), grouped as the keyboard guide is, with the keys the person chose. Type to narrow it; Esc closes. */
export function ShortcutSheet({ onClose, onOpenSettings }: Props): ReactElement {
  useKeymap(); // a shortcut changed in Settings shows here at once
  const web = useIsWebBuild();
  const [query, setQuery] = useState('');
  const sheetRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useFocusTrap(sheetRef, { onEscape: onClose });
  const groups = filterSheet(shortcutSheet({ web, mac: isMac() }), query);

  return (
    <div className="app-overlay" onClick={onClose}>
      <div className="shortcut-sheet" role="dialog" aria-modal="true" aria-labelledby={titleId} ref={sheetRef} onClick={(e) => e.stopPropagation()}>
        <header className="shortcut-sheet__head">
          <h2 id={titleId} className="shortcut-sheet__title">Keyboard shortcuts</h2>
          <label className="shortcut-sheet__search">
            <Search size={16} aria-hidden="true" />
            <input type="search" aria-label="Search shortcuts" placeholder="Search shortcuts…" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <IconButton label="Close" onClick={onClose}><X size={16} /></IconButton>
        </header>
        <div className="shortcut-sheet__body">
          {groups.length === 0 ? <p className="shortcut-sheet__empty">No shortcut matches</p> : groups.map((g, i) => (
            <section key={g.title} className="shortcut-sheet__group" aria-labelledby={`${titleId}-${i}`}>
              <h3 id={`${titleId}-${i}`}>{g.title}</h3>
              {g.about ? <p className="shortcut-sheet__note">{g.about}</p> : null}
              <ul>
                {g.rows.map((r) => (
                  <li key={r.what} className="shortcut-sheet__row">
                    <span className="shortcut-sheet__what">
                      {r.what}
                      {r.about ? <span className="shortcut-sheet__about">{r.about}</span> : null}
                    </span>
                    <Keys row={r} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <footer className="shortcut-sheet__foot">
          <span>You can change the app's and the Inbox's shortcuts.</span>
          <Button variant="ghost" size="sm" onClick={onOpenSettings}>Change shortcuts</Button>
        </footer>
      </div>
    </div>
  );
}
