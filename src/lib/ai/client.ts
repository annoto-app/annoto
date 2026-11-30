import { invoke } from '@tauri-apps/api/core';

/** AI connection settings as the Rust side reports them (src-tauri/src/ai_settings.rs). */
export interface AiSettingsView {
  /** `http://127.0.0.1:<port>/mcp`, or null when the endpoint isn't listening. */
  endpoint: string | null;
  fullToken: string;
  feedToken: string;
  refreshCommand: string;
  intervalMin: number;
}

export const getAiSettings = (): Promise<AiSettingsView> => invoke('ai_settings_get');

export const setAiSettings = (refreshCommand: string, intervalMin: number): Promise<AiSettingsView> =>
  invoke('ai_settings_set', { refreshCommand, intervalMin });

export const regenerateTokens = (): Promise<AiSettingsView> => invoke('ai_regenerate_tokens');

/** One refresh-command run as Rust reports it (`ai://refresh`, `ai_refresh_status`). */
export interface RefreshEvent {
  state: 'running' | 'ok' | 'error';
  atMs: number;
  error: string | null;
}

export const refreshNow = (): Promise<void> => invoke('ai_refresh_now');

export const getRefreshStatus = (): Promise<RefreshEvent | null> => invoke('ai_refresh_status');

/** Where the user's login shell finds `claude`, or null. */
export const detectClaude = (): Promise<string | null> => invoke('ai_detect_claude');

export const mcpReady = (): Promise<void> => invoke('mcp_ready');

export const mcpReply = (id: number, body: string | null): Promise<void> => invoke('mcp_reply', { id, body });
