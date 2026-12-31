import { useState, type ReactElement } from 'react';
import { Button } from '../ui/Button';
import { defaultKeys, isDefault, resetKeys, useKeymap, type ActionId } from '../../lib/keymap/keymap';
import { applyLauncherKeys } from '../../lib/keymap/launcherKeys';
import { moveAnywhereKeys } from '../../lib/dictation/anywhere';
import { SettingRow } from './SettingRow';
import { KeyCapture } from './KeyCapture';
import { isMac } from './keys';
import { useIsWebBuild } from '../../stores/syncController';

/** A changeable action, or a fixed one: its keycaps, each list one way to type it. */
type Row = ActionId | { what: string; keys: string[][] };
interface Group { title: string; rows: Row[]; about?: Partial<Record<ActionId, string>> }

// Changeable ones are action ids (lib/keymap); the rest are fixed: ⌘1–9 and ⌘↵ in App.tsx and
// SearchPalette, the editor's suggestion triggers in DocEditor.
// The web build has no launcher (the desktop app's system-wide hotkey) and no dictation (its speech model).
function groups(web: boolean): Group[] {
  const mod = isMac() ? '⌘' : 'Ctrl';
  const editor: Row[] = [{ what: 'Find in the page', keys: [[mod, 'F']] }, { what: 'Insert a block', keys: [['/']] }, { what: 'Link a note', keys: [['[['], ['@']] }, { what: 'Add a date', keys: [['!']] }];
  const app: Row[] = ['search', 'newObject', 'newTab', 'closeTab', 'reopenTab', 'copyLink', 'back', 'forward', 'sidebar', 'shortcuts', { what: 'Go to tab 1–9', keys: [[mod, '1–9']] }, { what: 'Open a result in a new tab', keys: [[mod, '↵']] }];
  return [
    {
      title: 'App',
      rows: web ? app : [...app, 'launcher'],
      about: { launcher: 'Works from any app while Annoto runs', back: "The mouse's back button too", forward: "The mouse's forward button too", shortcuts: 'Lists every shortcut' },
    },
    {
      title: 'Inbox',
      rows: ['inboxNext', 'inboxPrev', 'inboxType', 'inboxLink', 'inboxArchive', 'inboxCapture'],
      about: { inboxNext: 'The arrows move too' },
    },
    {
      title: 'Editor',
      rows: web ? editor : ['dictate', ...editor],
      about: { dictate: 'Hold, speak, let go. A tap listens until the next press; Esc drops it' },
    },
  ];
}

/** Keyboard: every shortcut, where it works; the app's and the Inbox's are the person's to change. */
export function KeyboardSection(): ReactElement {
  useKeymap(); // the rows re-render as a shortcut changes
  const web = useIsWebBuild();
  const [resetError, setResetError] = useState<string | null>(null);
  async function resetAll() {
    setResetError(null);
    try {
      if (!isDefault('launcher')) await applyLauncherKeys(defaultKeys('launcher'));
      if (!isDefault('dictate')) await moveAnywhereKeys(defaultKeys('dictate'));
      resetKeys();
    } catch (e) {
      setResetError(e instanceof Error ? e.message : String(e));
    }
  }
  return (
    <>
      <h2 className="settings__title">Keyboard</h2>
      <p className="settings__text">Click a shortcut and type the new one. Esc keeps it as it is.</p>
      {groups(web).map((g) => (
        <section key={g.title}>
          <h3 className="settings__sub">{g.title}</h3>
          <ul className="setup-list setup-list--compact" aria-label={g.title}>
            {g.rows.map((r) => typeof r === 'string'
              ? <KeyCapture key={r} id={r} about={g.about?.[r]} />
              : (
                <SettingRow key={r.what} name={r.what}>
                  {r.keys.map((caps, i) => (
                    <span key={caps.join()} className="hotkey hotkey--static">
                      {i > 0 ? <span className="hotkey__or">or</span> : null}
                      {caps.map((k) => <kbd key={k}>{k}</kbd>)}
                    </span>
                  ))}
                </SettingRow>
              ))}
          </ul>
        </section>
      ))}
      <div className="settings__actions">
        <Button variant="ghost" size="sm" onClick={() => void resetAll()}>Reset all shortcuts</Button>
        {resetError ? <p className="settings__text settings__error" role="alert">{resetError}</p> : null}
      </div>
    </>
  );
}
