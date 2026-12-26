import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { createTestClient } from '../../lib/db/testClient';
import { runMigrations } from '../../lib/db/migrations';
import { createRepos } from '../../lib/db/index';
import { createFeedStore, type FeedStore } from '../../stores/useFeedStore';
import { FeedProvider } from '../../stores/FeedContext';
import { todayIso } from '../../lib/date/day';
import type { AiSettingsView } from '../../lib/ai/client';
import { ConnectAiSettings } from './ConnectAiPanel';

const client = vi.hoisted(() => ({
  getAiSettings: vi.fn(),
  setAiSettings: vi.fn(),
  regenerateTokens: vi.fn(),
}));
vi.mock('../../lib/ai/client', () => client);

const SETTINGS: AiSettingsView = { endpoint: 'http://127.0.0.1:47821/mcp', fullToken: 'a'.repeat(60) + 'f00d', feedToken: 'b'.repeat(64), refreshCommand: '', intervalMin: 15 };

async function renderPanel() {
  const db = createTestClient();
  await runMigrations(db);
  const feed: FeedStore = createFeedStore(createRepos(db).feed, { captureBlock: async () => {}, loadTasks: async () => {}, today: todayIso, runRefresh: async () => {}, enableClaudeCode: async () => ({ refreshCommand: '', intervalMin: 15 }) });
  const { container } = render(<FeedProvider store={feed}><ConnectAiSettings /></FeedProvider>);
  await screen.findByRole('heading', { name: 'AI' });
  return { feed, container };
}

beforeEach(() => {
  client.getAiSettings.mockResolvedValue(SETTINGS);
  client.setAiSettings.mockImplementation(async (refreshCommand: string, intervalMin: number) => ({ ...SETTINGS, refreshCommand, intervalMin }));
  client.regenerateTokens.mockResolvedValue({ ...SETTINGS, fullToken: 'c'.repeat(60) + 'beef' });
  Object.assign(navigator, { clipboard: { writeText: vi.fn(async () => {}) } });
});

describe('ConnectAiSettings', () => {
  it('loads settings, masks the token, and copies the Claude Code snippet', async () => {
    await renderPanel();
    expect(await screen.findByText(SETTINGS.endpoint!)).toBeInTheDocument();
    expect(screen.queryByText(SETTINGS.fullToken)).toBeNull();
    expect(screen.getByText(/f00d$/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /copy claude code command/i }));
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith(expect.stringContaining(`Bearer ${SETTINGS.fullToken}`)));
    expect(await screen.findByText(/copied/i)).toBeInTheDocument();
  });

  it('the Claude Code example fills the command; Save calls setAiSettings with command and clamped interval', async () => {
    const { feed } = await renderPanel();
    await screen.findByText(SETTINGS.endpoint!);
    fireEvent.click(screen.getByRole('button', { name: 'Set up' }));
    fireEvent.click(screen.getByRole('button', { name: /claude code example/i }));
    const command = screen.getByLabelText(/refresh command/i) as HTMLTextAreaElement;
    expect(command.value).toMatch(/^claude -p /);
    fireEvent.change(screen.getByLabelText(/every/i), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
    await waitFor(() => expect(client.setAiSettings).toHaveBeenCalledWith(command.value, 5));
    expect(feed.getState()).toMatchObject({ refreshCommand: command.value, intervalMin: 5 });
  });

  it('regenerates tokens and shows the new one', async () => {
    await renderPanel();
    await screen.findByText(SETTINGS.endpoint!);
    fireEvent.click(screen.getByRole('button', { name: /regenerate tokens/i }));
    expect(await screen.findByText(/beef$/)).toBeInTheDocument();
  });

  it('says so when the endpoint is not running', async () => {
    client.getAiSettings.mockResolvedValue({ ...SETTINGS, endpoint: null });
    await renderPanel();
    expect(await screen.findByText(/endpoint isn't running/i)).toBeInTheDocument();
  });

  it('the Claude Code example uses the binary Annoto found', async () => {
    const { feed } = await renderPanel();
    await screen.findByText(SETTINGS.endpoint!);
    act(() => feed.getState().setClaudePath('/opt/homebrew/bin/claude'));
    fireEvent.click(screen.getByRole('button', { name: 'Set up' }));
    fireEvent.click(screen.getByRole('button', { name: /claude code example/i }));
    expect((screen.getByLabelText(/refresh command/i) as HTMLTextAreaElement).value).toMatch(/^"\/opt\/homebrew\/bin\/claude" -p /);
  });

  // The page is about the person's own AI and sources: it used to name Slack, email and ClickUp as the sources.
  it('names no connector as the source and offers the generic config first', async () => {
    const { container } = await renderPanel();
    await screen.findByText(SETTINGS.endpoint!);
    const prose = [...container.querySelectorAll('p')].map((p) => p.textContent).join(' ');
    expect(prose).not.toMatch(/Slack|ClickUp|Gmail/);
    const titles = [...container.querySelectorAll('.connect-ai__snippet-head span')].map((s) => s.textContent);
    expect(titles[0]).toMatch(/any mcp client/i);
  });

  it('shows three numbered steps; once an AI has written the Home, steps 1 and 2 say so and the setup folds away', async () => {
    const { feed, container } = await renderPanel();
    await screen.findByText(SETTINGS.endpoint!);
    const steps = container.querySelectorAll('ol > li');
    expect([...steps].map((li) => li.querySelector('.setup-row__name')?.textContent)).toEqual(['Add Annoto to your AI', 'Choose your sources', 'Refresh on its own']);
    expect(steps[0].querySelector('.setup-row__mark')).toHaveTextContent('1');

    act(() => feed.setState({ syncs: [{ source: 'mail', lastSyncedAt: new Date(Date.now() - 5.5 * 60_000).toISOString(), clientName: 'Desk client' }] }));
    expect(screen.getByText('Connected · Desk client wrote the Home 5 min ago')).toBeInTheDocument();
    expect(screen.getByText('From Mail. Add or remove connectors in your AI.')).toBeInTheDocument();
    expect(screen.queryByText(SETTINGS.endpoint!)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Connect another' }));
    expect(screen.getByText(SETTINGS.endpoint!)).toBeInTheDocument();
  });

  it('a saved refresh command shows its schedule, or why its last run failed', async () => {
    client.getAiSettings.mockResolvedValue({ ...SETTINGS, refreshCommand: 'claude -p hi', intervalMin: 30 });
    const { feed } = await renderPanel();
    expect(await screen.findByText('Every 30 min while Annoto is open')).toBeInTheDocument();
    expect(screen.getByLabelText(/refresh command/i)).toHaveValue('claude -p hi');
    act(() => feed.getState().setRefresh({ state: 'error', at: new Date().toISOString(), error: 'exit 1' }));
    expect(screen.getByText('The last refresh failed: exit 1')).toBeInTheDocument();
  });

  it('settings that cannot be read say so, and Try again reads them again', async () => {
    client.getAiSettings.mockRejectedValueOnce(new Error('database is locked'));
    const db = createTestClient();
    await runMigrations(db);
    const feed: FeedStore = createFeedStore(createRepos(db).feed, { captureBlock: async () => {}, loadTasks: async () => {}, today: todayIso, runRefresh: async () => {}, enableClaudeCode: async () => ({ refreshCommand: '', intervalMin: 15 }) });
    render(<FeedProvider store={feed}><ConnectAiSettings /></FeedProvider>);
    expect(await screen.findByText("Couldn't read the AI settings")).toBeInTheDocument();
    expect(screen.getByText('database is locked')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(SETTINGS.endpoint!)).toBeInTheDocument();
  });

  it('counts an AI that only wrote in the notes as connected', async () => {
    const db = createTestClient();
    await runMigrations(db);
    const feed = createFeedStore(createRepos(db).feed, { captureBlock: async () => {}, loadTasks: async () => {}, today: todayIso, runRefresh: async () => {}, enableClaudeCode: async () => ({ refreshCommand: '', intervalMin: 15 }) });
    const change = { id: 1, at: new Date(Date.now() - 5 * 60_000).toISOString(), client: 'Test client', action: 'append' as const, objectId: 'x', title: 'Garden plan', detail: null, undoneAt: null };
    render(<FeedProvider store={feed}><ConnectAiSettings newestChange={change} /></FeedProvider>);
    expect(await screen.findByText('Connected · Test client changed a note 5 min ago')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Connect another' })).toBeInTheDocument();
  });
});
