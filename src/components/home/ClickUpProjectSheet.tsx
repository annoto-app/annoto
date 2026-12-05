import { useRef, useState, type ReactElement } from 'react';
import type { FeedItem } from '../../lib/feed/types';
import { shortDate, todayIso } from '../../lib/date/day';
import { initials } from '../../lib/home/waiting';
import { sourceLabel } from '../../lib/feed/syncLabel';
import { WaitTime } from './WaitingSection';
import { useNow } from './useNow';
import { EmptyState } from '../ui/EmptyState';
import { CheckSquare } from '../../lib/icons/ui';

interface Props {
  project: FeedItem;
  /** Open asks about this project, listed before its tasks. */
  waiting: FeedItem[];
  openExternal(url: string): void;
  /** Creates the Annoto project and opens it; null when there is no Project type to create it in. */
  onTrack: (() => Promise<void>) | null;
}

const DAY_MS = 86_400_000;

function lateness(due: string | null, today: string): string | null {
  if (!due) return null;
  if (due === today) return 'today';
  if (due > today) return shortDate(due);
  return `${Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${due}T00:00:00Z`)) / DAY_MS)}d late`;
}

/**
 * A tracker project's most urgent open tasks (LifeOS spec §4.4, compact layout). A theme has
 * no page of its own in the tracker, so each task links to the tracker.
 */
export function ClickUpProjectSheet({ project, waiting, openExternal, onTrack }: Props): ReactElement {
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  // A ref, not state: a second click in the same tick must see the first one.
  const busy = useRef(false);
  const today = todayIso();
  const now = useNow(60_000);
  const data = project.data.kind === 'project' ? project.data : { openCount: 0, topTasks: [] };
  const more = data.openCount - data.topTasks.length;
  const tracker = sourceLabel(project.source);

  const track = async () => {
    if (!onTrack || busy.current) return;
    busy.current = true;
    setCreating(true);
    try {
      await onTrack();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      busy.current = false;
      setCreating(false);
    }
  };

  return (
    <div className="home-plist" role="region" aria-label={`${project.title} in ${tracker}`}>
      {waiting.length > 0 ? (
        <>
          <p className="home-plist__label">Waiting on you</p>
          <ul className="home-list">
            {waiting.map((a) => {
              const at = a.data.kind === 'ask' ? a.data.askedAt : null;
              return (
                <li key={a.id}>
                  <button type="button" className="home-row home-pperson" disabled={!a.url} onClick={() => a.url && openExternal(a.url)}>
                    <span className="home-av home-av--sm" aria-hidden="true">{initials(a.who ?? '')}</span>
                    <span className="home-row__title home-trunc">
                      {a.who ? <><span className="home-person__who">{a.who}</span>{' '}</> : null}{a.title}
                    </span>
                    <WaitTime ms={at ? now.getTime() - Date.parse(at) : null} />
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="home-plist__label">Open in {tracker}</p>
        </>
      ) : null}
      {data.topTasks.length > 0 ? (
        <ul className="home-list">
          {data.topTasks.map((t) => (
            <li key={`${t.key ?? ''}${t.title}`}>
              <button type="button" className="home-row home-ptask" disabled={!t.url} onClick={() => t.url && openExternal(t.url)}>
                <span className="home-row__title home-trunc">
                  {t.key ? <><span className="home-key">{t.key}</span>{' '}</> : null}{t.title}
                </span>
                {t.status ? <span className="home-chip">{t.status}</span> : <span />}
                <span className="home-late">{lateness(t.due, today)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : <EmptyState icon={<CheckSquare />} title="No open tasks yet" hint="They show after the next refresh." />}
      <div className="home-plist__foot">
        {more > 0 ? <span>+{more} more in {tracker}</span> : null}
        {onTrack ? <button type="button" className="home-link" disabled={creating} onClick={() => void track()}>Track in Annoto</button> : null}
      </div>
      {error ? <p className="home-alert" role="alert">{error}</p> : null}
    </div>
  );
}
