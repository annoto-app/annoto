import { invoke } from '@tauri-apps/api/core';

/** AI connection settings as the Rust side reports them (src-tauri/src/ai_settings.rs). */
export interface AiSettingsView {
  /** `http://127.0.0.1:<port>/mcp`, or null when the endpoint isn't listening. */
  endpoint: string | null;
  fullToken: string;
  intervalMin: number;
}

export const getAiSettings = (): Promise<AiSettingsView> => invoke('ai_settings_get');

export const setAiSettings = (intervalMin: number): Promise<AiSettingsView> => invoke('ai_settings_set', { intervalMin });

export const regenerateTokens = (): Promise<AiSettingsView> => invoke('ai_regenerate_tokens');

/** One account's run as Rust reports it (`ai://refresh`, `ai_refresh_status`). */
export interface RefreshEvent {
  account: string;
  state: 'running' | 'ok' | 'error';
  atMs: number;
  error: string | null;
}

/** Read now: every account, or one. */
export const refreshNow = (account?: string): Promise<void> => invoke('ai_refresh_now', { account: account ?? null });

export const getRefreshStatus = (): Promise<RefreshEvent[]> => invoke('ai_refresh_status');

// ── The accounts that fill the Home (src-tauri/src/ai_accounts.rs) ──────────

export type AiProvider = 'claude' | 'chatgpt' | 'command';

export interface AiConnector {
  id: string;
  name: string;
  /** The person wants it read. */
  on: boolean;
  /** False: it is not connected to the account, or not any more. */
  ready: boolean;
  /** The feed source its rows go under, before the account is added (lib/feed/source). */
  source: string;
}

export interface AiAccount {
  id: string;
  provider: AiProvider;
  /** Signed in from Annoto; false: whoever the tool is already signed in as. */
  ownLogin: boolean;
  email: string | null;
  plan: string | null;
  /** What it is for, in the person's words ("Work"): the Home groups by it. */
  role: string | null;
  /** Its connectors have been read. */
  looked: boolean;
  /** The person's own command (`command` accounts). */
  command: string;
  connectors: AiConnector[];
}

export const getAccounts = (): Promise<AiAccount[]> => invoke('ai_accounts');

/** Whether the provider's tool is installed, and who it is already signed in as. */
export const checkProvider = (provider: AiProvider): Promise<{ installed: boolean; email: string | null }> => invoke('ai_provider', { provider });

/** Adds an account. With `ownLogin` the browser opens on the provider's own sign-in, and this resolves once it is done there. */
export const addAccount = (provider: AiProvider, ownLogin: boolean): Promise<AiAccount> => invoke('ai_account_add', { provider, ownLogin });

export const cancelSignIn = (): Promise<void> => invoke('ai_account_cancel');

export const saveCommand = (id: string | null, command: string): Promise<AiAccount> => invoke('ai_account_command', { id, command });

/** Reads who is signed in and what is connected again. */
export const lookAgain = (id: string): Promise<AiAccount> => invoke('ai_account_look', { id });

/** The tool's own sign-in once more, in the browser. */
export const signInAgain = (id: string): Promise<AiAccount> => invoke('ai_account_sign_in', { id });

export const setConnector = (id: string, connector: string, on: boolean): Promise<AiAccount> => invoke('ai_account_connector', { id, connector, on });

/** Says what the account is for; null: nothing in particular. */
export const setRole = (id: string, role: string | null): Promise<AiAccount> => invoke('ai_account_role', { id, role });

export const removeAccount = (id: string): Promise<void> => invoke('ai_account_remove', { id });

export const mcpReady = (): Promise<void> => invoke('mcp_ready');

export const mcpReply = (id: number, body: string | null): Promise<void> => invoke('mcp_reply', { id, body });
