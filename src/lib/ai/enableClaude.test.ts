import { describe, it, expect, vi } from 'vitest';

vi.mock('./client', () => ({ getAiSettings: vi.fn(), detectClaude: vi.fn(), setAiSettings: vi.fn() }));

import * as client from './client';
import { enableClaudeCode } from './enableClaude';

function withSaved(intervalMin: number) {
  vi.mocked(client.getAiSettings).mockResolvedValue({ endpoint: null, fullToken: '', feedToken: '', refreshCommand: '', intervalMin });
  vi.mocked(client.detectClaude).mockResolvedValue('/opt/homebrew/bin/claude');
  vi.mocked(client.setAiSettings).mockImplementation(async (refreshCommand, interval) => ({ endpoint: null, fullToken: '', feedToken: '', refreshCommand, intervalMin: interval }));
}

describe('enableClaudeCode', () => {
  it('saves the preset with the detected claude and at least an hour between runs', async () => {
    withSaved(15);
    const saved = await enableClaudeCode();
    expect(saved.refreshCommand).toMatch(/^"\/opt\/homebrew\/bin\/claude" -p /);
    expect(saved.intervalMin).toBe(60);
  });

  it('keeps a longer interval the person chose', async () => {
    withSaved(120);
    expect((await enableClaudeCode()).intervalMin).toBe(120);
  });
});
