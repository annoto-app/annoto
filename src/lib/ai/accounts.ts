import type { RefreshStatus } from '../feed/types';
import type { AiAccount, AiProvider } from './client';

/** What the person calls each provider. */
export const PROVIDER_NAME: Record<AiProvider, string> = { claude: 'Claude', chatgpt: 'ChatGPT', command: 'Your command' };

/** "Claude · maya@example.com" */
export const accountName = (a: AiAccount): string => (a.email ? `${PROVIDER_NAME[a.provider]} · ${a.email}` : PROVIDER_NAME[a.provider]);

const IDLE: RefreshStatus = { state: 'idle', at: null, error: null };

/** Whether signing in once more may put a failed reading right (messages from src-tauri/src/ai_tools.rs, refresh.rs). */
export const canSignInAgain = (error: string | null | undefined): boolean => /sign in again/i.test(error ?? '');

/** All accounts' runs as one: reading while any reads, failed (and whose) when any failed, else the last good one. */
export function overall(runs: Readonly<Record<string, RefreshStatus>>): RefreshStatus {
  const newest = (state: RefreshStatus['state']) =>
    Object.entries(runs).filter(([, r]) => r.state === state).map(([account, r]) => (state === 'error' ? { ...r, account } : r))
      .reduce<RefreshStatus | null>((a, b) => (a && (a.at ?? '') >= (b.at ?? '') ? a : b), null);
  return newest('running') ?? newest('error') ?? newest('ok') ?? IDLE;
}
