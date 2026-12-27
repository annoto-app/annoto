import { useEffect, useState, type ReactElement } from 'react';
import { getVersion } from '@tauri-apps/api/app';
import { useTheme, type ThemeChoice } from '../../hooks/useTheme';
import { SettingRow } from './SettingRow';
import { shortcutLabel } from './keys';
import { useKeymap } from '../../lib/keymap/keymap';
import { useIsWebBuild } from '../../stores/syncController';
import { Switch } from '../ui/Switch';
import { setRemindersOn, useRemindersOn } from '../../lib/reminders/prefs';
import { Kbd } from '../ui/Kbd';
import { Segmented } from '../ui/Segmented';
import { setFirstWeekday, useFirstWeekday } from '../../lib/date/firstWeekday';

const THEMES: { value: ThemeChoice; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
];

const FIRST_DAYS: { value: 'sunday' | 'monday'; label: string }[] = [
  { value: 'sunday', label: 'Sunday' },
  { value: 'monday', label: 'Monday' },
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

/** General (settings spec §3): the look, the week's first day, reminders and the launcher (desktop app only), and which Annoto this is. */
export function GeneralSection(): ReactElement {
  const { choice, setChoice } = useTheme();
  const version = useVersion();
  const web = useIsWebBuild();
  const reminders = useRemindersOn();
  const firstDay = useFirstWeekday();
  useKeymap(); // the launcher row follows Settings › Keyboard
  return (
    <>
      <h2 className="settings__title">General</h2>
      <h3 className="settings__sub">Appearance</h3>
      <ul className="setup-list">
        <SettingRow name={<span id="settings-theme">Theme</span>} about="Light, dark, or the same as your system">
          <Segmented name="settings-theme" aria-labelledby="settings-theme" value={choice} options={THEMES} onChange={setChoice} />
        </SettingRow>
      </ul>
      <h3 className="settings__sub">Dates</h3>
      <ul className="setup-list">
        <SettingRow name={<span id="settings-first-day">Weeks start on</span>} about="In the Calendar, the date picker and the Weekly review">
          <Segmented name="settings-first-day" aria-labelledby="settings-first-day" value={firstDay === 0 ? 'sunday' : 'monday'} options={FIRST_DAYS} onChange={(day) => setFirstWeekday(day === 'sunday' ? 0 : 1)} />
        </SettingRow>
      </ul>
      {web ? null : (
        <>
          <h3 className="settings__sub">Reminders</h3>
          <ul className="setup-list">
            <SettingRow name="Remind me of to-dos with a time" about="A notification from this computer at the to-do's time. Click it to open the note">
              <Switch checked={reminders} onChange={(e) => setRemindersOn(e.target.checked)} aria-label="Remind me of to-dos with a time" />
            </SettingRow>
          </ul>
          <h3 className="settings__sub">Launcher</h3>
          <ul className="setup-list">
            <SettingRow name="Open from any app" about="Capture a thought, save a link, take a screenshot, record an audio note, or find a note">
              <Kbd>{shortcutLabel('launcher')}</Kbd>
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
