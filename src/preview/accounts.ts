import type { AiAccount, AiConnector, AiProvider } from '../lib/ai/client';

// The Home's AI accounts in the preview: `?preview&ai` starts with two (`&out`: the second is signed out), plain `?preview` with none. Signing in takes a moment and always works.

const connector = (name: string, on: boolean, ready = true): AiConnector => ({ id: name, name, on, ready, source: name.toLowerCase().replace(/ /g, '-') });
const WAIT_MS = 1_500;
const wait = () => new Promise((done) => setTimeout(done, WAIT_MS));

const out = new URLSearchParams(location.search).has('out');
let accounts: AiAccount[] = new URLSearchParams(location.search).has('ai') ? [
  { id: 'main', provider: 'claude', ownLogin: false, email: 'maya@example.com', plan: 'max', role: 'Work', looked: true, command: '',
    connectors: [connector('Gmail', true), connector('Slack', true), connector('ClickUp', true), connector('Google Drive', false), connector('Linear', false, false)] },
  { id: 'b2c3d4e5', provider: 'chatgpt', ownLogin: true, email: 'maya@harbor.example', plan: 'plus', role: 'Volunteering', looked: true, command: '',
    connectors: [connector('Gmail', true), connector('GitHub', false)] },
] : [];

const put = (next: AiAccount): AiAccount => {
  accounts = accounts.some((a) => a.id === next.id) ? accounts.map((a) => (a.id === next.id ? next : a)) : [...accounts, next];
  return next;
};

/** Answers the account commands; undefined for any other. */
export function accountsAnswer(cmd: string, args: Record<string, unknown> | undefined): unknown {
  const found = accounts.find((a) => a.id === args?.id);
  switch (cmd) {
    case 'ai_accounts': return accounts;
    case 'ai_refresh_status': return accounts.map((a) => ({ account: a.id, atMs: Date.now() - 4 * 60_000, ...(out && a.ownLogin ? { state: 'error', error: 'Signed out: sign in again' } : { state: 'ok', error: null }) }));
    // ?preview&nocli: neither tool is installed.
    case 'ai_provider': return wait().then(() => ({ installed: !new URLSearchParams(location.search).has('nocli'), email: args?.provider === 'claude' ? 'maya@example.com' : null }));
    case 'ai_account_add': return wait().then(() => put({
      id: crypto.randomUUID().slice(0, 8), provider: args?.provider as AiProvider, ownLogin: args?.ownLogin === true, email: args?.ownLogin ? 'maya@studio.example' : 'maya@example.com',
      plan: 'pro', role: null, looked: true, command: '', connectors: [connector('Gmail', true), connector('Slack', true), connector('Google Calendar', false)],
    }));
    case 'ai_account_command': return put({ ...(found ?? { id: crypto.randomUUID().slice(0, 8), provider: 'command', ownLogin: false, email: null, plan: null, role: null, looked: false, connectors: [] }), command: String(args?.command) });
    case 'ai_account_look': case 'ai_account_sign_in': return wait().then(() => found);
    case 'ai_account_connector': return found ? put({ ...found, connectors: found.connectors.map((c) => (c.id === args?.connector ? { ...c, on: args?.on === true } : c)) }) : undefined;
    case 'ai_account_role': return found ? put({ ...found, role: (args?.role as string | null) ?? null }) : undefined;
    case 'ai_account_remove': accounts = accounts.filter((a) => a.id !== args?.id); return null;
    case 'ai_refresh_now': case 'ai_account_cancel': return null;
    default: return undefined;
  }
}
