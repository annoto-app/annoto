import { useEffect, useState, type ReactElement } from 'react';
import { Button } from '../ui/Button';
import { getAiSettings, regenerateTokens, setAiSettings, type AiSettingsView } from '../../lib/ai/client';
import { currentPlatform, DEFAULT_REFRESH_INTERVAL_MIN, mcpSnippets, refreshPreset } from '../../lib/ai/snippets';
import { useFeedSelector, useFeedStoreApi } from '../../stores/FeedContext';

const MIN_INTERVAL = 5;
const MAX_INTERVAL = 240;
const DEFAULT_INTERVAL = DEFAULT_REFRESH_INTERVAL_MIN;
const COPIED_MS = 1500;

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const masked = (token: string) => `${'•'.repeat(8)}${token.slice(-4)}`;
const clampInterval = (n: number) => Math.min(MAX_INTERVAL, Math.max(MIN_INTERVAL, Number.isFinite(n) ? Math.round(n) : DEFAULT_INTERVAL));

function CopyButton({ label, text }: { label: string; text: string }): ReactElement {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="secondary"
      size="sm"
      aria-label={`Copy ${label}`}
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), COPIED_MS);
        });
      }}
    >
      {copied ? 'Copied' : 'Copy'}
    </Button>
  );
}

function Snippet({ title, label, text }: { title: string; label: string; text: string }): ReactElement {
  return (
    <div className="connect-ai__snippet">
      <div className="connect-ai__snippet-head">
        <span>{title}</span>
        <CopyButton label={label} text={text} />
      </div>
      <pre>{text}</pre>
    </div>
  );
}

/** Connect AI (spec 2026-10-18 §6.6), as Settings' AI section: any MCP client, the person's own connectors, the optional refresh command. */
export function ConnectAiSettings(): ReactElement {
  const feed = useFeedStoreApi();
  const claudePath = useFeedSelector((s) => s.claudePath);
  const [settings, setSettings] = useState<AiSettingsView | null>(null);
  const [command, setCommand] = useState('');
  const [interval, setIntervalMin] = useState(String(DEFAULT_INTERVAL));
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getAiSettings()
      .then((s) => {
        setSettings(s);
        setCommand(s.refreshCommand);
        setIntervalMin(String(s.intervalMin));
      })
      .catch((e: unknown) => setError(errorText(e)));
  }, []);

  async function save() {
    try {
      const s = await setAiSettings(command.trim(), clampInterval(Number(interval)));
      setSettings(s);
      setIntervalMin(String(s.intervalMin));
      feed.getState().setRefreshConfig(s.refreshCommand, s.intervalMin);
      setStatus('Saved');
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
  }

  async function regenerate() {
    try {
      setSettings(await regenerateTokens());
      setStatus('New tokens — update every connected AI client');
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
  }

  const snippets = settings?.endpoint ? mcpSnippets(settings.endpoint, settings.fullToken) : null;

  return (
    <div className="connect-ai">
        <h2 className="settings__title">Connect an AI</h2>
        <p className="connect-ai__text">
          Annoto never reads your chat, email or tasks itself. An AI you already use reads them with the connectors you choose
          and writes the Home list through Annoto's MCP server. It can also read and add notes and tasks.
        </p>

        {error ? <p className="home-alert" role="alert">{error}</p> : null}
        {status ? <p className="connect-ai__status" role="status">{status}</p> : null}

        <h3 className="connect-ai__h">1. Add Annoto to your AI</h3>
        <p className="connect-ai__text">Any client that supports MCP works.</p>
        {settings && !settings.endpoint ? (
          <p className="connect-ai__text">The MCP endpoint is not running — another program may be using its port. Restart Annoto to retry.</p>
        ) : null}
        {settings && snippets ? (
          <>
            <dl className="connect-ai__facts">
              <dt>Endpoint</dt><dd><code>{settings.endpoint}</code></dd>
              <dt>Token</dt>
              <dd className="connect-ai__token">
                <code>{masked(settings.fullToken)}</code>
                <CopyButton label="token" text={settings.fullToken} />
                <Button variant="ghost" size="sm" onClick={() => void regenerate()}>Regenerate tokens</Button>
              </dd>
            </dl>
            <Snippet title="Any MCP client — JSON config" label="generic config" text={snippets.generic} />
            <Snippet title="Clients that only start local servers, such as Claude Desktop" label="local server config" text={snippets.claudeDesktop} />
            <Snippet title="Claude Code — run in a terminal" label="Claude Code command" text={snippets.claudeCode} />
          </>
        ) : null}

        <h3 className="connect-ai__h">2. Choose your sources</h3>
        <p className="connect-ai__text">
          In your AI, turn on the connectors for the tools you use: a chat, an email account, a task tracker, any mix.
          Annoto asks for who is waiting on you, your open tasks and your projects, from whatever it can reach.
        </p>

        <h3 className="connect-ai__h">3. Automatic refresh</h3>
        <p className="connect-ai__text">
          Without a command, the list updates whenever you ask your AI to refresh Annoto's Home.
          With one, Annoto runs it while its window is open, at most every N minutes, and right away when you
          come back to an old list. Any AI command-line tool that takes a prompt and MCP servers works.
        </p>
        <p className="connect-ai__text">
          The command reads text anyone can send you, so let it read your sources and nothing else. Annoto runs it from an
          empty folder with <code>ANNOTO_MCP_CONFIG</code>, a token that can fill this list but not read your notes.
          The Claude Code example also has no file or shell tools and allows only the read-only tools listed in it:
          a few common connectors to start from, so swap in the ones you use.
        </p>
        <label className="connect-ai__label" htmlFor="connect-ai-command">Refresh command</label>
        <textarea
          id="connect-ai-command"
          className="connect-ai__input connect-ai__command"
          rows={3}
          spellCheck={false}
          value={command}
          placeholder="Empty — refresh manually"
          onChange={(e) => setCommand(e.target.value)}
        />
        <div className="connect-ai__row">
          <Button variant="secondary" size="sm" onClick={() => {
            setCommand(refreshPreset(currentPlatform(), claudePath));
            setIntervalMin((v) => String(Math.max(Number(v) || 0, DEFAULT_REFRESH_INTERVAL_MIN)));
          }}>Claude Code example</Button>
          <label className="connect-ai__label" htmlFor="connect-ai-interval">Every</label>
          <input
            id="connect-ai-interval"
            className="connect-ai__input connect-ai__interval"
            type="number"
            min={MIN_INTERVAL}
            max={MAX_INTERVAL}
            value={interval}
            onChange={(e) => setIntervalMin(e.target.value)}
          />
          <span className="connect-ai__unit">min</span>
          <Button variant="primary" size="sm" disabled={!settings} onClick={() => void save()}>Save</Button>
        </div>
    </div>
  );
}
