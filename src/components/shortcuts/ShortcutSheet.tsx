import { useId, useState, type ReactElement } from 'react';
import { isMac, useKeymap } from '../../lib/keymap/keymap';
import { filterSheet, shortcutSheet, type SheetRow } from '../../lib/keymap/shortcuts';
import { Search } from '../../lib/icons/ui';
import { useIsWebBuild } from '../../stores/syncController';
import { Button } from '../ui/Button';
import { Dialog, useDialog } from '../ui/Dialog';
import { Input } from '../ui/Input';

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
  const dialog = useDialog(onClose);
  const titleId = useId();
  const groups = filterSheet(shortcutSheet({ web, mac: isMac() }), query);

  return (
    <Dialog
      control={dialog}
      size="lg"
      title="Keyboard shortcuts"
      bodyClassName="shortcut-sheet"
      headerEnd={
        <Input
          type="search"
          aria-label="Search shortcuts"
          placeholder="Search shortcuts…"
          leadingIcon={<Search />}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      }
      footer={
        <>
          <span className="an-dialog__note">You can change the app's and the Inbox's shortcuts.</span>
          <Button variant="ghost" onClick={onOpenSettings}>Change shortcuts</Button>
        </>
      }
    >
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
    </Dialog>
  );
}
