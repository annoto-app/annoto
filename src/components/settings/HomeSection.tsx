import type { ReactElement } from 'react';
import { EyeOff } from 'lucide-react';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { SettingRow } from './SettingRow';
import { useFeedSelector, useFeedStoreApi } from '../../stores/FeedContext';
import { sourceLabel } from '../../lib/feed/syncLabel';
import { isoDayOf, shortDate } from '../../lib/date/day';
import type { FeedMute } from '../../lib/feed/mutes';

/** One mute as the list says it: what it hides, then whose, from where and since when. */
function muteText(m: FeedMute): { name: string; about: string } {
  const since = `since ${shortDate(isoDayOf(new Date(m.createdAt)))}`;
  return m.scope === 'person'
    ? { name: `Everything from ${m.who} in ${sourceLabel(m.source)}`, about: `Muted on “${m.title}” · ${since}` }
    : { name: `“${m.title}” and similar`, about: `${m.who} · any source · ${since}` };
}

/**
 * Home (docs/home.md#not-relevant): what the person marked Not relevant on the Home, newest first, each with
 * Show again. The list syncs, like the Home's rows, so it is the same on every device.
 */
export function HomeSection(): ReactElement {
  const mutes = useFeedSelector((s) => s.mutes);
  const feed = useFeedStoreApi();
  return (
    <>
      <h2 className="settings__title">Home</h2>
      <h3 className="settings__sub">Not relevant</h3>
      <p className="settings__text">Rows you marked Not relevant stay off the Home, and your AI is told not to send them again.</p>
      {mutes.length ? (
        <ul className="setup-list">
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
