import { detectClaude, getAiSettings, setAiSettings } from './client';
import { currentPlatform, DEFAULT_REFRESH_INTERVAL_MIN, refreshPreset } from './snippets';

/** Make Claude Code the AI Annoto asks, at most once an hour (keeps a longer interval). */
export async function enableClaudeCode(): Promise<{ refreshCommand: string; intervalMin: number }> {
  const [current, claudePath] = await Promise.all([getAiSettings(), detectClaude()]);
  const interval = Math.max(current.intervalMin, DEFAULT_REFRESH_INTERVAL_MIN);
  const saved = await setAiSettings(refreshPreset(currentPlatform(), claudePath), interval);
  return { refreshCommand: saved.refreshCommand, intervalMin: saved.intervalMin };
}
