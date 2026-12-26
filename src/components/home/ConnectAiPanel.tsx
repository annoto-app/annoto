import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { Button } from '../ui/Button';
import { CopyButton } from '../ui/CopyButton';
import { showToast } from '../toast/toastStore';
import { Input, Textarea } from '../ui/Input';
import { SettingRow, StatusMark, type Tone } from '../settings/SettingRow';
import { getAiSettings, regenerateTokens, setAiSettings, type AiSettingsView } from '../../lib/ai/client';
import { currentPlatform, DEFAULT_REFRESH_INTERVAL_MIN, mcpSnippets, refreshPreset } from '../../lib/ai/snippets';
import { ageText } from '../../lib/calendar/today';
import { aiName, sourceLabel } from '../../lib/feed/syncLabel';
import type { FeedSync, RefreshStatus } from '../../lib/feed/types';
import type { AiChange } from '../../lib/db/AiChangeRepo';
import { useFeedSelector, useFeedStoreApi } from '../../stores/FeedContext';
import { useNow } from './useNow';

const MIN_INTERVAL = 5;
const MAX_INTERVAL = 240;
const DEFAULT_INTERVAL = DEFAULT_REFRESH_INTERVAL_MIN;
/** How often the steps' "5 min ago" moves on. */
const AGO_TICK_MS = 30_000;

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const masked = (token: string) => `${'•'.repeat(8)}${token.slice(-4)}`;
const clampInterval = (n: number) => Math.min(MAX_INTERVAL, Math.max(MIN_INTERVAL, Number.isFinite(n) ? Math.round(n) : DEFAULT_INTERVAL));
const ago = (iso: string, now: number) => `${ageText(Math.max(0, now - Date.parse(iso)))} ago`;

const sayFailed = (text: string) => () => showToast({ key: 'copy', tone: 'error', text });
const copyFailed = sayFailed("Couldn't copy it. Select the text and copy it.");
/** The token shows as dots here. */
const tokenFailed = sayFailed("Couldn't copy the token. It is in the configs below, to select by hand.");

function Snippet({ title, label, text }: { title: string; label: string; text: string }): ReactElement {
  return (
    <div className="connect-ai__snippet">
      <div className="connect-ai__snippet-head">
        <span>{title}</span>
        <CopyButton size="sm" aria-label={`Copy ${label}`} text={text} onFail={copyFailed} />
      </div>
      <pre>{text}</pre>
    </div>
  );
}

interface Step { tone: Tone; about: ReactNode }

/** Step 1: the MCP server is up, and an AI has written through it: the Home, or a note. */
function connectStep(settings: AiSettingsView | null, newest: FeedSync | null, change: AiChange | undefined, now: number): Step {
  if (settings && !settings.endpoint) {
    return { tone: 'todo', about: "The MCP endpoint isn't running: another program may be using its port. Restart Annoto to try again." };
  }
  if (change && (!newest || change.at > newest.lastSyncedAt)) return { tone: 'ok', about: `Connected · ${change.client ?? 'your AI'} changed a note ${ago(change.at, now)}` };
  if (newest) return { tone: 'ok', about: `Connected · ${newest.clientName ?? 'your AI'} wrote the Home ${ago(newest.lastSyncedAt, now)}` };
  return { tone: 'idle', about: 'Paste one of these into any client that supports MCP.' };
}

/** Step 2: the sources the AI has read so far. */
function sourcesStep(syncs: FeedSync[]): Step {
  const ask = 'Annoto asks for who is waiting on you, your open tasks and your projects, from whatever it can reach.';
  if (!syncs.length) return { tone: 'idle', about: `In your AI, turn on the connectors for the tools you use: a chat, an email account, a task tracker, any mix. ${ask}` };
  const names = [...new Set(syncs.map((s) => sourceLabel(s.source)))].join(', ');
  return { tone: 'ok', about: `From ${names}. Add or remove connectors in your AI.` };
}

/** Step 3, optional: the saved refresh command and how its last run went. */
function refreshStep(settings: AiSettingsView | null, refresh: RefreshStatus, now: number): Step {
  if (!settings?.refreshCommand) return { tone: 'idle', about: "Optional. Without it, the Home updates when you ask your AI to refresh Annoto's Home." };
  if (refresh.state === 'running') return { tone: 'busy', about: `Asking ${aiName(settings.refreshCommand)} now…` };
  if (refresh.state === 'error') return { tone: 'todo', about: `The last refresh failed: ${refresh.error ?? 'no reason given'}` };
  const last = refresh.state === 'ok' && refresh.at ? ` · last ran ${ago(refresh.at, now)}` : '';
  return { tone: 'ok', about: `Every ${settings.intervalMin} min while Annoto is open${last}` };
}

type Failure = { where: 'load' | 'token' | 'save'; text: string } | null;

/**
 * Settings › AI (spec 2026-10-18 §6.6): three numbered steps, each with its status. Add Annoto to any MCP client,
 * turn on the person's own connectors there, and optionally let Annoto run a refresh command itself.
 */
export function ConnectAiSettings({ newestChange }: { newestChange?: AiChange }): ReactElement {
  const feed = useFeedStoreApi();
  const claudePath = useFeedSelector((s) => s.claudePath);
  const syncs = useFeedSelector((s) => s.syncs);
  const refresh = useFeedSelector((s) => s.refresh);
  const [settings, setSettings] = useState<AiSettingsView | null>(null);
  const [command, setCommand] = useState('');
  const [interval, setIntervalMin] = useState(String(DEFAULT_INTERVAL));
  const [note, setNote] = useState<{ where: 'token' | 'save'; text: string } | null>(null);
  const [failure, setFailure] = useState<Failure>(null);
  const [showSetup, setShowSetup] = useState(false);
  const [refreshOpen, setRefreshOpen] = useState(false);

  const [attempt, setAttempt] = useState(0);
  const now = useNow(AGO_TICK_MS).getTime();

  useEffect(() => {
    let live = true;
    getAiSettings()
      .then((s) => {
        if (!live) return;
        setSettings(s);
        setCommand(s.refreshCommand);
        setIntervalMin(String(s.intervalMin));
      })
      .catch((e: unknown) => live && setFailure({ where: 'load', text: errorText(e) }));
    return () => { live = false; };
  }, [attempt]);
  const retry = () => {
    setFailure(null);
    setAttempt((n) => n + 1);
  };

  async function save() {
    try {
      const s = await setAiSettings(command.trim(), clampInterval(Number(interval)));
      setSettings(s);
      setIntervalMin(String(s.intervalMin));
      feed.getState().setRefreshConfig(s.refreshCommand, s.intervalMin);
      setNote({ where: 'save', text: 'Saved' });
      setFailure(null);
    } catch (e) {
      setFailure({ where: 'save', text: errorText(e) });
    }
  }

  async function regenerate() {
    try {
      setSettings(await regenerateTokens());
      setNote({ where: 'token', text: 'New token: update every connected AI client' });
      setFailure(null);
    } catch (e) {
      setFailure({ where: 'token', text: errorText(e) });
    }
  }

  const newest = syncs.length ? syncs.reduce((a, b) => (a.lastSyncedAt > b.lastSyncedAt ? a : b)) : null;
  const snippets = settings?.endpoint ? mcpSnippets(settings.endpoint, settings.fullToken) : null;
  const connect = connectStep(settings, newest, newestChange, now);
  const sources = sourcesStep(syncs);
  const auto = refreshStep(settings, refresh, now);
  const connected = connect.tone === 'ok';
  const setupShown = !connected || showSetup;
  const refreshShown = refreshOpen || !!settings?.refreshCommand;
  const failed = (where: NonNullable<Failure>['where']) => (failure?.where === where ? <p className="settings__error" role="alert">{failure.text}</p> : null);
  const noted = (where: 'token' | 'save') => (note?.where === where ? <span className="connect-ai__note" role="status">{note.text}</span> : null);

  const setup = settings && snippets && setupShown ? (
    <div className="setup-row__more">
      <dl className="connect-ai__facts">
        <dt>Endpoint</dt><dd><code>{settings.endpoint}</code></dd>
        <dt>Token</dt>
        <dd className="connect-ai__token">
          <code>{masked(settings.fullToken)}</code>
          <CopyButton size="sm" aria-label="Copy token" text={settings.fullToken} onFail={tokenFailed} />
          <Button variant="ghost" size="sm" onClick={() => void regenerate()}>Regenerate tokens</Button>
          {noted('token')}
        </dd>
      </dl>
      {failed('token')}
      <Snippet title="Any MCP client — JSON config" label="generic config" text={snippets.generic} />
      <Snippet title="Clients that only start local servers, such as Claude Desktop" label="local server config" text={snippets.claudeDesktop} />
      <Snippet title="Claude Code — run in a terminal" label="Claude Code command" text={snippets.claudeCode} />
    </div>
  ) : undefined;

  const refreshBody = refreshShown ? (
    <div className="setup-row__more">
      <Textarea id="connect-ai-command" className="connect-ai__command" label="Refresh command" rows={3} spellCheck={false}
        value={command} placeholder="Empty — refresh by asking your AI" onChange={(e) => setCommand(e.target.value)}
        hint="Any AI command-line tool that takes a prompt and MCP servers. Annoto runs it while its window is open, at most this often, and right away when you come back to an old list." />
      <div className="setup-row__actions">
        <Button variant="secondary" size="sm" onClick={() => {
          setCommand(refreshPreset(currentPlatform(), claudePath));
          setIntervalMin((v) => String(Math.max(Number(v) || 0, DEFAULT_REFRESH_INTERVAL_MIN)));
        }}>Claude Code example</Button>
        <label className="connect-ai__label" htmlFor="connect-ai-interval">Every</label>
        <Input id="connect-ai-interval" size="sm" className="connect-ai__interval" type="number" min={MIN_INTERVAL} max={MAX_INTERVAL}
          value={interval} onChange={(e) => setIntervalMin(e.target.value)} />
        <span className="connect-ai__unit">min</span>
        <Button variant="primary" size="sm" disabled={!settings} onClick={() => void save()}>Save</Button>
        {noted('save')}
      </div>
      {failed('save')}
      <p className="connect-ai__fine">
        Keep the command read-only: it reads messages anyone can send you. Annoto runs it from an empty folder
        with <code>ANNOTO_MCP_CONFIG</code>, a token that can fill the Home but not read your notes. The Claude Code
        example has no file or shell tools and allows only the read-only connector tools it lists; swap in the ones you use.
      </p>
    </div>
  ) : undefined;

  return (
    <>
      <h2 className="settings__title">AI</h2>
      <p className="settings__text">
        Connect an AI you already use. It reads your chat, email and tasks with the connectors you choose and fills the
        Home through Annoto's MCP server; it can also read and add notes and tasks. Annoto itself never reads them.
      </p>
      {failure?.where === 'load' ? (
        <ul className="setup-list">
          <SettingRow lead={<StatusMark tone="todo" />} name="Couldn't read the AI settings" about={failure.text}>
            <Button variant="secondary" size="sm" onClick={retry}>Try again</Button>
          </SettingRow>
        </ul>
      ) : (
        <ol className="setup-list connect-ai__steps">
          <SettingRow lead={<StatusMark tone={connect.tone} step={1} />} name="Add Annoto to your AI" about={connect.about} extra={setup}>
            {connected && snippets ? (
              <Button variant="ghost" size="sm" aria-expanded={showSetup} onClick={() => setShowSetup((v) => !v)}>
                {showSetup ? 'Hide setup' : 'Connect another'}
              </Button>
            ) : null}
          </SettingRow>
          <SettingRow lead={<StatusMark tone={sources.tone} step={2} />} name="Choose your sources" about={sources.about} />
          <SettingRow lead={<StatusMark tone={auto.tone} step={3} />} name="Refresh on its own" about={auto.about} extra={refreshBody}>
            {settings?.refreshCommand ? null : (
              <Button variant="secondary" size="sm" aria-expanded={refreshOpen} onClick={() => setRefreshOpen((v) => !v)}>
                {refreshOpen ? 'Hide' : 'Set up'}
              </Button>
            )}
          </SettingRow>
        </ol>
      )}
    </>
  );
}
