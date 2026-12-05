import { useEffect, useRef, useState, type ReactElement } from 'react';
import { Plug, RefreshCw, UserCheck } from 'lucide-react';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { IconButton } from '../ui/IconButton';
import { useFeedSelector, useFeedStoreApi } from '../../stores/FeedContext';
import { useIsWebBuild } from '../../stores/syncController';
import { aiName, sourceLabel, syncLabel } from '../../lib/feed/syncLabel';
import type { FeedState } from '../../stores/useFeedStore';
import { todayIso } from '../../lib/date/day';
import { waitingRows } from '../../lib/home/waiting';
import type { Openers } from './reply';
import { Person } from './PersonRow';
import { useNow } from './useNow';
import { dismissToast, showToast, undoKeyHint } from '../toast/toastStore';

const PEOPLE_CAP = 6;
const TICK_MS = 60_000;
const RUNNING_TICK_MS = 1_000;

const UNDO_MS = 5_000;
/** Set on this device when the person said "Not now" to connecting an AI: the card becomes one quiet line. */
const NOT_NOW_KEY = 'annoto-home-ai-not-now';

/** What the Undo toast says was just done to a row. */
function doneText(done: NonNullable<FeedState['lastDone']>): string {
  if (done.mute?.scope === 'person') return `${done.mute.who} in ${sourceLabel(done.mute.source)} · muted`;
  const what = done.mute ? 'not relevant' : done.until ? 'snoozed until tomorrow' : 'done';
  return `${done.who ? `${done.who} · ` : ''}${what}`;
}

function readNotNow(): boolean {
  try {
    return localStorage.getItem(NOT_NOW_KEY) === '1';
  } catch {
    return false;
  }
}

interface EmptyProps {
  refreshCommand: string;
  intervalMin: number;
  claudePath: string | null;
  /** The web build: the AI connects only to the desktop app, and only that runs the refresh command. */
  web: boolean;
  /** The person said "Not now": one quiet line instead of the card, until an AI is set up. */
  notNow: boolean;
  /** Rows already show (promises from the person's notes): an AI would add the rest. */
  hasRows: boolean;
  onNotNow(): void;
  onRefresh(): void;
  onUseClaude(): void;
  onConnect(): void;
}

/** Nothing has come back yet: say who Annoto will ask, or the quickest way to set that up. */
function Empty({ web, refreshCommand, intervalMin, claudePath, notNow, hasRows, onNotNow, onRefresh, onUseClaude, onConnect }: EmptyProps): ReactElement {
  const who = hasRows ? 'who is waiting in chat and email' : 'who is waiting on you';
  const later = <Button variant="ghost" size="sm" onClick={onNotNow}>Not now</Button>;
  if (notNow && !refreshCommand) {
    // Parked by "Not now": the same line, unframed, with one way back.
    return web
      ? <EmptyState icon={<Plug />} title={`Connect an AI in the desktop app to see ${who}`} />
      : <EmptyState data-home-later="" icon={<Plug />} title={`Connect an AI to see ${who}`}
          action={<Button variant="ghost" size="sm" onClick={onConnect}>Connect an AI</Button>} />;
  }
  if (web) {
    return (
      <EmptyState framed data-home-setup="" icon={<Plug />} title={`Connect an AI in the desktop app to see ${who}`}
        hint="Your AI writes this list through the desktop app from the chat, email and task tracker you connect. It shows here too." action={later} />
    );
  }
  if (refreshCommand) {
    return (
      <EmptyState framed data-home-setup="" icon={<RefreshCw />} title={`Ready to ask ${aiName(refreshCommand)}`}
        hint={`Annoto asks it while this window is open, at most every ${intervalMin} minutes.`}
        action={<Button variant="primary" size="sm" onClick={onRefresh}>Refresh now</Button>} />
    );
  }
  if (claudePath) {
    return (
      <EmptyState framed data-home-setup="" icon={<Plug />} title={`See ${who} with Claude Code`}
        hint="Annoto asks it with your own Slack, Gmail and ClickUp connectors while this window is open. It cannot read your notes."
        action={<>
          <Button variant="primary" size="sm" onClick={onUseClaude}>Use Claude Code</Button>
          <Button variant="secondary" size="sm" onClick={onConnect}>Other AI…</Button>
          {later}
        </>} />
    );
  }
  return (
    <EmptyState framed data-home-setup="" icon={<Plug />} title={`Connect an AI to see ${who}`}
      hint="It reads the chat, email and task tracker you connect, and lists who is waiting on you, your tasks and projects."
      action={<><Button variant="secondary" size="sm" onClick={onConnect}>Connect an AI</Button>{later}</>} />
  );
}

interface Props extends Openers {
  onConnect(): void;
}

/** "Waiting on you" (LifeOS spec §4.3): one row per person, with the refresh line. */
export function WaitingSection({ openExternal, openNote, onConnect }: Props): ReactElement {
  const items = useFeedSelector((s) => s.items);
  const syncs = useFeedSelector((s) => s.syncs);
  const error = useFeedSelector((s) => s.error);
  const refresh = useFeedSelector((s) => s.refresh);
  const refreshCommand = useFeedSelector((s) => s.refreshCommand);
  const intervalMin = useFeedSelector((s) => s.intervalMin);
  const claudePath = useFeedSelector((s) => s.claudePath);
  const lastDone = useFeedSelector((s) => s.lastDone);
  const feed = useFeedStoreApi();
  const web = useIsWebBuild();
  // Undo stays for a few seconds, then the ask is done (or snoozed) for good (also when the Home closes before).
  useEffect(() => {
    if (!lastDone) return;
    const id = showToast({
      key: 'home-done',
      tone: 'done',
      text: doneText(lastDone),
      duration: UNDO_MS,
      action: { label: 'Undo', hint: undoKeyHint(), run: () => void feed.getState().undoDone() },
      onClose: () => { if (feed.getState().lastDone === lastDone) feed.getState().clearDone(); },
    });
    return () => dismissToast(id);
  }, [lastDone, feed]);
  const [allPeople, setAllPeople] = useState(false);
  const [notNow, setNotNow] = useState(readNotNow);
  const section = useRef<HTMLElement>(null);
  const sayNotNow = () => {
    // From the keyboard, focus goes on to the parked line's button rather than off the page.
    const fromCard = section.current?.querySelector('[data-home-setup]')?.contains(document.activeElement) ?? false;
    setNotNow(true);
    try { localStorage.setItem(NOT_NOW_KEY, '1'); } catch { /* storage blocked: the line holds until the app closes */ }
    if (fromCard) requestAnimationFrame(() => section.current?.querySelector<HTMLElement>('[data-home-later] button')?.focus());
  };
  // Seconds while a run is going, so its elapsed time visibly moves.
  const now = useNow(refresh.state === 'running' ? RUNNING_TICK_MS : TICK_MS);
  const today = todayIso();
  const sync = syncLabel(syncs, now, intervalMin, refresh, aiName(refreshCommand));
  const rows = waitingRows(items, now);
  const shown = allPeople ? rows : rows.slice(0, PEOPLE_CAP);
  const refreshNow = () => void feed.getState().refreshNow();
  const open: Openers = { openExternal, openNote };

  return (
    <section ref={section} className="home-sec" aria-labelledby="home-waiting">
      <div className="home-sec__h">
        <h2 id="home-waiting" className="home-sec__title" tabIndex={-1}>
          Waiting on you{rows.length > 0 ? <span className="home-sec__count">{rows.length}</span> : null}
        </h2>
        {/* Never synced: the empty card below carries the one call to action, so no second set up here. */}
        {sync.tone !== 'never' ? (
          <div className="home-sync">
            <p className={`home-sync__text home-sync__text--${sync.tone}`}>{sync.text}</p>
            {/* No command: Annoto has no AI to ask yet, so ↻ leads to setting one up. Neither works on the web. */}
            {web ? null : (
              <>
                <IconButton size="sm" label="Refresh" disabled={sync.tone === 'running'} onClick={refreshCommand ? refreshNow : onConnect}>
                  <RefreshCw size={14} />
                </IconButton>
                <Button variant="ghost" size="sm" leadingIcon={<Plug size={14} />} onClick={onConnect}>Connect an AI</Button>
              </>
            )}
          </div>
        ) : null}
      </div>
      {sync.tone === 'error' && refresh.error ? (
        <details className="home-sync__details">
          <summary>Details</summary>
          <pre>{refresh.error}</pre>
        </details>
      ) : null}
      {error ? <p className="home-alert" role="alert">Couldn't update the list: {error}</p> : null}

      {/* Promises from the person's notes come without an AI: they show before the card that offers one. */}
      {rows.length > 0 ? (
        <ul className="home-list home-people">
          {shown.map((row) => <Person key={row.key} row={row} items={items} today={today} now={now} open={open} />)}
        </ul>
      ) : null}
      {!allPeople && rows.length > PEOPLE_CAP ? (
        <button type="button" className="home-more" onClick={() => setAllPeople(true)}>+{rows.length - PEOPLE_CAP} more people</button>
      ) : null}
      {sync.tone === 'never' ? (
        <Empty
          web={web}
          refreshCommand={refreshCommand}
          intervalMin={intervalMin}
          claudePath={claudePath}
          notNow={notNow}
          hasRows={rows.length > 0}
          onNotNow={sayNotNow}
          onRefresh={refreshNow}
          onUseClaude={() => void feed.getState().enableClaudeCode()}
          onConnect={onConnect}
        />
      ) : rows.length === 0 && syncs.length > 0 ? (
        <EmptyState icon={<UserCheck />} title="Nobody is waiting on you" />
      ) : null}

    </section>
  );
}
