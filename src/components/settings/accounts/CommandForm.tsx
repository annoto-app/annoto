import { useState, type ReactElement } from 'react';
import { saveCommand, type AiAccount } from '../../../lib/ai/client';
import { useFeedStoreApi } from '../../../stores/FeedContext';
import { Button } from '../../ui/Button';
import { Textarea } from '../../ui/Input';

/** For any other AI: the command line Annoto runs to have the Home filled. */
export function CommandForm({ account, onDone }: { account?: AiAccount; onDone(): void }): ReactElement {
  const feed = useFeedStoreApi();
  const [command, setCommand] = useState(account?.command ?? '');
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    try {
      const saved = await saveCommand(account?.id ?? null, command);
      const { accounts, setAccounts, refreshNow } = feed.getState();
      setAccounts([...accounts.filter((a) => a.id !== saved.id), saved]);
      void refreshNow(saved.id);
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <div className="setup-row__more">
      <Textarea className="connect-ai__command" label="Command" rows={4} spellCheck={false} value={command} onChange={(e) => setCommand(e.target.value)}
        hint="Any AI command-line tool that takes a prompt and MCP servers. Ask it to call home_get_items, follow the rules and call home_set_items." />
      <p className="connect-ai__fine">
        Annoto runs it from an empty folder with <code>ANNOTO_MCP_URL</code>, <code>ANNOTO_FEED_TOKEN</code> and <code>ANNOTO_MCP_CONFIG</code>: a
        token that fills the Home and cannot read your notes. Give the tool read-only access: it reads messages anyone can send you.
      </p>
      {error ? <p className="settings__error" role="alert">{error}</p> : null}
      <div className="setup-row__actions">
        <Button variant="primary" size="sm" disabled={!command.trim()} onClick={() => void save()}>Save</Button>
        <Button variant="ghost" size="sm" onClick={onDone}>Cancel</Button>
      </div>
    </div>
  );
}
