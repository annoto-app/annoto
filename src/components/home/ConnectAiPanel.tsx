import { useEffect, useState, type ReactElement } from 'react';
import { Button } from '../ui/Button';
import { CopyButton } from '../ui/CopyButton';
import { showToast } from '../toast/toastStore';
import { SettingRow, StatusMark } from '../settings/SettingRow';
import { getAiSettings, regenerateTokens, type AiSettingsView } from '../../lib/ai/client';
import { mcpSnippets } from '../../lib/ai/snippets';
import { ageText } from '../../lib/calendar/today';
import type { AiChange } from '../../lib/db/AiChangeRepo';
import { useNav } from '../../stores/NavContext';
import { useNow } from './useNow';

/** How often the row's "5 min ago" moves on. */
const AGO_TICK_MS = 30_000;

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const masked = (token: string) => `${'•'.repeat(8)}${token.slice(-4)}`;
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

type Failure = { where: 'load' | 'token'; text: string } | null;

/**
 * Settings › AI: an AI app the person connects by hand, so it can search, read and write their notes. What fills the Home
 * by itself is in Settings › Home (settings/accounts).
 */
export function ConnectAiSettings({ newestChange }: { newestChange?: AiChange }): ReactElement {
  const { openTarget } = useNav();
  const [settings, setSettings] = useState<AiSettingsView | null>(null);
  const [saved, setSaved] = useState(false);
  const [failure, setFailure] = useState<Failure>(null);
  const [shown, setShown] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const now = useNow(AGO_TICK_MS).getTime();

  useEffect(() => {
    let live = true;
    getAiSettings()
      .then((s) => { if (live) setSettings(s); })
      .catch((e: unknown) => { if (live) setFailure({ where: 'load', text: errorText(e) }); });
    return () => { live = false; };
  }, [attempt]);
  const retry = () => {
    setFailure(null);
    setAttempt((n) => n + 1);
  };
  const regenerate = async () => {
    try {
      setSettings(await regenerateTokens());
      setSaved(true);
      setFailure(null);
    } catch (e) {
      setFailure({ where: 'token', text: errorText(e) });
    }
  };

  const snippets = settings?.endpoint ? mcpSnippets(settings.endpoint, settings.fullToken) : null;
  const about = settings && !settings.endpoint
    ? "Annoto's connection isn't running: another program may be using its port. Restart Annoto to try again."
    : newestChange ? `${newestChange.client ?? 'Your AI'} changed a note ${ago(newestChange.at, now)}` : 'For apps that support MCP, such as Claude Desktop, Claude Code or Cursor';
  const tone = settings && !settings.endpoint ? 'todo' : newestChange ? 'ok' : 'idle';
  const setup = settings && snippets && shown ? (
    <div className="setup-row__more">
      <dl className="connect-ai__facts">
        <dt>Endpoint</dt><dd><code>{settings.endpoint}</code></dd>
        <dt>Token</dt>
        <dd className="connect-ai__token">
          <code>{masked(settings.fullToken)}</code>
          <CopyButton size="sm" aria-label="Copy token" text={settings.fullToken} onFail={tokenFailed} />
          <Button variant="ghost" size="sm" onClick={() => void regenerate()}>Regenerate token</Button>
          {saved ? <span className="connect-ai__note" role="status">New token: update every connected app</span> : null}
        </dd>
      </dl>
      {failure?.where === 'token' ? <p className="settings__error" role="alert">{failure.text}</p> : null}
      <Snippet title="Any MCP client — JSON config" label="generic config" text={snippets.generic} />
      <Snippet title="Clients that only start local servers, such as Claude Desktop" label="local server config" text={snippets.claudeDesktop} />
      <Snippet title="Claude Code — run in a terminal" label="Claude Code command" text={snippets.claudeCode} />
    </div>
  ) : undefined;

  return (
    <>
      <h2 className="settings__title">AI</h2>
      <p className="settings__text">
        Let an AI app you use search, read and write your notes. To see who is waiting on you, you need none of this:{' '}
        <button type="button" className="home-textlink" onClick={() => openTarget({ kind: 'settings', section: 'home' })}>add an account in Home</button>.
      </p>
      <ul className="setup-list connect-ai__steps">
        {failure?.where === 'load' ? (
          <SettingRow lead={<StatusMark tone="todo" />} name="Couldn't read the AI settings" about={failure.text}>
            <Button variant="secondary" size="sm" onClick={retry}>Try again</Button>
          </SettingRow>
        ) : (
          <SettingRow lead={<StatusMark tone={tone} />} name="Connect an AI app to your notes" about={about} extra={setup}>
            {snippets ? <Button variant="secondary" size="sm" aria-expanded={shown} onClick={() => setShown((v) => !v)}>{shown ? 'Hide' : 'Set up'}</Button> : null}
          </SettingRow>
        )}
      </ul>
    </>
  );
}
