import { useEffect, useState, type ReactElement } from 'react';
import { getVersion } from '@tauri-apps/api/app';
import { useTheme, type ThemeChoice } from '../../hooks/useTheme';
import { SettingRow } from './SettingRow';
import { shortcutLabel } from './keys';
import { useKeymap } from '../../lib/keymap/keymap';
import { useIsWebBuild } from '../../stores/syncController';
import { Button } from '../ui/Button';
import { Switch } from '../ui/Switch';
import { WhatsNew } from '../updates/WhatsNew';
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
  const [news, setNews] = useState(false);
  const reminders = useRemindersOn();
  const firstDay = useFirstWeekday();
  useKeymap(); // the launcher row follows Settings › Keyboard
  return (
    <>
      <h2 className="settings__title">General</h2>
      <ul className="setup-list" aria-label="Look and dates">
        <SettingRow name={<span id="settings-theme">Theme</span>}>
          <Segmented name="settings-theme" aria-labelledby="settings-theme" value={choice} options={THEMES} onChange={setChoice} />
        </SettingRow>
        <SettingRow name={<span id="settings-first-day">Weeks start on</span>} about="In the Calendar, the date picker and the Weekly review">
          <Segmented name="settings-first-day" aria-labelledby="settings-first-day" value={firstDay === 0 ? 'sunday' : 'monday'} options={FIRST_DAYS} onChange={(day) => setFirstWeekday(day === 'sunday' ? 0 : 1)} />
        </SettingRow>
      </ul>
      {web ? null : (
        <ul className="setup-list" aria-label="On this computer">
          <SettingRow name="Remind me of to-dos with a time" about="A notification from this computer at the to-do's time. Click it to open the note">
            <Switch checked={reminders} onChange={(e) => setRemindersOn(e.target.checked)} aria-label="Remind me of to-dos with a time" />
          </SettingRow>
          <SettingRow name="Open the launcher from any app" about="Capture a thought, save a link, take a screenshot, record an audio note, or find a note">
            <Kbd>{shortcutLabel('launcher')}</Kbd>
          </SettingRow>
        </ul>
      )}
      <p className="settings__about">
        <span className="settings__version">{version ? `Annoto ${version}` : 'Annoto'}</span>
        {web ? 'The web app: notes are encrypted in this browser before they reach your server' : 'Your notes, recordings and summaries stay on this computer'}
        <Button variant="ghost" size="sm" className="settings__news" onClick={() => setNews(true)}>What&apos;s new</Button>
      </p>
      {news ? <WhatsNew from="0.0.0" arriving={false} onClose={() => setNews(false)} /> : null}
    </>
  );
}
