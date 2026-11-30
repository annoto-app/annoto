import { useEffect, useState, type ReactElement } from 'react';
import { getVersion } from '@tauri-apps/api/app';
import { useTheme, type ThemeChoice } from '../../hooks/useTheme';
import { SettingRow } from './SettingRow';
import { shortcutLabel } from './keys';
import { useKeymap } from '../../lib/keymap/keymap';
import { useIsWebBuild } from '../../stores/syncController';

const THEMES: { value: ThemeChoice; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
];

/** The app's version, once Tauri answers (nothing in a plain browser). */
function useVersion(): string | null {
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    getVersion().then((v) => { if (live) setVersion(v); }).catch(() => {});
    return () => { live = false; };
  }, []);
  return version;
}

/** General (settings spec §3): the look, the launcher (desktop app only), and which Annoto this is. */
export function GeneralSection(): ReactElement {
  const { choice, setChoice } = useTheme();
  const version = useVersion();
  const web = useIsWebBuild();
  useKeymap(); // the launcher row follows Settings › Keyboard
  return (
    <>
      <h2 className="settings__title">General</h2>
      <h3 className="settings__sub">Appearance</h3>
      <ul className="setup-list">
        <SettingRow name={<span id="settings-theme">Theme</span>} about="Light, dark, or the same as your system">
          <div className="settings__seg" role="radiogroup" aria-labelledby="settings-theme">
            {THEMES.map((t) => (
              <label key={t.value} className="settings__seg-opt">
                <input type="radio" name="settings-theme" value={t.value} checked={choice === t.value} onChange={() => setChoice(t.value)} />
                {t.label}
              </label>
            ))}
          </div>
        </SettingRow>
      </ul>
      {web ? null : (
        <>
          <h3 className="settings__sub">Launcher</h3>
          <ul className="setup-list">
            <SettingRow name="Open from any app" about="Capture a thought, save a link, take a screenshot, record an audio note, or find a note">
              <kbd className="settings__kbd">{shortcutLabel('launcher')}</kbd>
            </SettingRow>
          </ul>
        </>
      )}
      <h3 className="settings__sub">About</h3>
      <ul className="setup-list">
        <SettingRow
          name={version ? `Annoto ${version}` : 'Annoto'}
          about={web ? 'The web app: notes are encrypted in this browser before they reach your server' : 'Your notes, recordings and summaries stay on this computer'}
        />
      </ul>
    </>
  );
}
