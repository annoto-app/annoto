import type { ReactElement } from 'react';
import { EyeOff } from 'lucide-react';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { SettingRow } from './SettingRow';
import { AccountsSection } from './accounts/AccountsSection';
import { useFeedSelector, useFeedStoreApi } from '../../stores/FeedContext';
import { sourceLabel } from '../../lib/feed/syncLabel';
import { isoDayOf, shortDate } from '../../lib/date/day';
import type { FeedMute } from '../../lib/feed/mutes';
import { Input } from '../ui/Input';
import { Switch } from '../ui/Switch';
import { useIsWebBuild } from '../../stores/syncController';
import { FOLLOW_UP_DAYS } from '../../lib/reminders/homeNudge';
import { setHomeNudgeAt, setHomeNudgeOn, useHomeNudgeAt, useHomeNudgeOn, useRemindersOn } from '../../lib/reminders/prefs';
import { dailyPromisePass, promisesAfterMeetings } from '../../lib/home/prefs';

/** One mute as the list says it: what it hides, then whose, from where and since when. */
function muteText(m: FeedMute): { name: string; about: string } {
  const since = `since ${shortDate(isoDayOf(new Date(m.createdAt)))}`;
  return m.scope === 'person'
    ? { name: `Everything from ${m.who} in ${sourceLabel(m.source)}`, about: `Muted on “${m.title}” · ${since}` }
    : { name: `“${m.title}” and similar`, about: `${m.who} · any source · ${since}` };
}

/** The morning nudge (desktop app): on or off, and when. It is a reminder, so it needs reminders on (General). */
function NudgeRows(): ReactElement {
  const reminders = useRemindersOn();
  const on = useHomeNudgeOn();
  const at = useHomeNudgeAt();
  const about = reminders
    ? `One notification a day, only when something needs you: what is due that day, and anyone you have waited on for ${FOLLOW_UP_DAYS} days`
    : 'Reminders are off: turn them on in General first';
  return (
    <>
      <h3 className="settings__sub">Morning nudge</h3>
      <ul className="setup-list">
        <SettingRow name="Nudge me about the day" about={about}>
          <Switch checked={reminders && on} disabled={!reminders} onChange={(e) => setHomeNudgeOn(e.target.checked)} aria-label="Nudge me about the day" />
        </SettingRow>
        {reminders && on ? (
          <SettingRow name={<label htmlFor="settings-nudge-at">At</label>} about="Snooze on the notification brings it back later">
            <Input id="settings-nudge-at" size="sm" type="time" value={at} onChange={(e) => setHomeNudgeAt(e.target.value)} />
          </SettingRow>
        ) : null}
      </ul>
    </>
  );
}

/** Promise finding (desktop app): whether a new meeting summary, and yesterday's Daily note, are read by themselves. */
function PromiseRows(): ReactElement {
  const on = promisesAfterMeetings.use();
  const daily = dailyPromisePass.use();
  return (
    <>
      <h3 className="settings__sub">Promises</h3>
      <ul className="setup-list">
        <SettingRow name="Find promises after a meeting"
          about={on
            ? 'When a recorded meeting’s summary is written, the writing model on this computer looks for what was promised. Nothing leaves this computer'
            : 'Off: Annoto looks only when you choose Find promises on a note'}>
          <Switch checked={on} onChange={(e) => promisesAfterMeetings.set(e.target.checked)} aria-label="Find promises after a meeting" />
        </SettingRow>
        <SettingRow name="Find promises in yesterday’s Daily note"
          about="Once a day, after Annoto has been idle a few minutes, the same model reads yesterday’s Daily note. Not while you record or dictate">
          <Switch checked={daily} onChange={(e) => dailyPromisePass.set(e.target.checked)} aria-label="Find promises in yesterday’s Daily note" />
        </SettingRow>
      </ul>
    </>
  );
}

/**
 * Home: the accounts that fill it, the morning nudge and promise finding (desktop app, this device's settings), and what the person marked Not relevant on the Home,
 * newest first, each with Show again. That list syncs, like the Home's rows, so it is the same on every device.
 */
export function HomeSection(): ReactElement {
  const mutes = useFeedSelector((s) => s.mutes);
  const feed = useFeedStoreApi();
  const web = useIsWebBuild();
  return (
    <>
      <h2 className="settings__title">Home</h2>
      {web ? null : <><AccountsSection /><NudgeRows /><PromiseRows /></>}
      <h3 className="settings__sub">Not relevant</h3>
      <p className="settings__text">Rows you marked Not relevant stay off the Home, and your AI is told not to send them again.</p>
      {mutes.length ? (
        <ul className="setup-list" aria-label="Hidden from the Home">
          {mutes.map((m) => {
            const { name, about } = muteText(m);
            return (
              <SettingRow key={m.id} name={name} about={about}>
                <Button variant="secondary" size="sm" aria-label={`Show again: ${name}`} onClick={() => void feed.getState().unmute(m.id)}>Show again</Button>
              </SettingRow>
            );
          })}
        </ul>
      ) : (
        <EmptyState framed icon={<EyeOff />} title="Nothing hidden" hint="On a Home row, press N or choose Not relevant in its More actions." />
      )}
    </>
  );
}
