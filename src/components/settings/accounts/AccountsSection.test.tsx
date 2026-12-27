import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createTestClient } from '../../../lib/db/testClient';
import { runMigrations } from '../../../lib/db/migrations';
import { createRepos } from '../../../lib/db/index';
import { createFeedStore } from '../../../stores/useFeedStore';
import { FeedProvider } from '../../../stores/FeedContext';
import { todayIso } from '../../../lib/date/day';
import type { AiAccount } from '../../../lib/ai/client';
import { testAccount, testConnector } from '../../../lib/ai/testAccount';
import { AccountsSection } from './AccountsSection';

const client = vi.hoisted(() => ({
  setAiSettings: vi.fn(), checkProvider: vi.fn(), addAccount: vi.fn(), cancelSignIn: vi.fn(), saveCommand: vi.fn(), lookAgain: vi.fn(), signInAgain: vi.fn(), setConnector: vi.fn(), removeAccount: vi.fn(),
}));
vi.mock('../../../lib/ai/client', () => client);
const openExternal = vi.hoisted(() => vi.fn());
vi.mock('../../../lib/openExternal', () => ({ openExternal }));

async function setup(accounts: AiAccount[] = []) {
  const db = createTestClient();
  await runMigrations(db);
  const runRefresh = vi.fn(async () => {});
  const feed = createFeedStore(createRepos(db).feed, { captureBlock: async () => {}, loadTasks: async () => {}, today: todayIso, runRefresh });
  feed.getState().setAccounts(accounts);
  render(<FeedProvider store={feed}><AccountsSection /></FeedProvider>);
  return { feed, runRefresh };
}

const pick = (provider: string) => {
  fireEvent.click(screen.getByRole('button', { name: /^Add (an|another) account$/ }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: provider }));
};

beforeEach(() => {
  vi.clearAllMocks();
  client.checkProvider.mockResolvedValue({ installed: true, email: 'maya@example.com' });
  client.setConnector.mockImplementation(async (_id: string, connector: string, on: boolean) => testAccount({ connectors: [testConnector('Gmail', { on: connector === 'Gmail' ? on : true }), testConnector('Slack')] }));
});

describe('adding an account', () => {
  it('uses the sign-in the computer already has, in two clicks, and reads it right away', async () => {
    client.addAccount.mockResolvedValue(testAccount({ id: 'a1' }));
    const { feed, runRefresh } = await setup();
    expect(screen.getByText('No account yet')).toBeInTheDocument();
    pick('Claude');
    expect(await screen.findByText('maya@example.com')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Use this account' }));
    expect(await screen.findByRole('list', { name: 'Accounts' })).toHaveTextContent('Claude · maya@example.com');
    expect(client.addAccount).toHaveBeenCalledWith('claude', false);
    expect(runRefresh).toHaveBeenCalledWith('a1');
    expect(feed.getState().accounts.map((a) => a.id)).toEqual(['a1']);
  });

  it('signs in someone else in the browser; Cancel goes back without an error', async () => {
    let fail: (reason: string) => void = () => {};
    client.addAccount.mockImplementation(() => new Promise((_, reject) => { fail = reject; }));
    await setup();
    pick('ChatGPT');
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in as someone else' }));
    expect(screen.getByRole('status')).toHaveTextContent('Finish signing in in your browser…');
    expect(client.addAccount).toHaveBeenCalledWith('chatgpt', true);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(client.cancelSignIn).toHaveBeenCalledTimes(1);
    await act(async () => fail('Cancelled'));
    expect(screen.getByRole('button', { name: 'Use this account' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('does not offer the computer’s own sign-in twice, and says why a sign-in failed', async () => {
    client.addAccount.mockRejectedValue('maya@example.com is already here. To add someone else, sign in as them.');
    await setup([testAccount()]);
    pick('Claude');
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in in the browser' }));
    expect(screen.queryByRole('button', { name: 'Use this account' })).toBeNull();
    expect(await screen.findByRole('alert')).toHaveTextContent('maya@example.com is already here');
  });

  it('says what to install when the tool is not there, and looks again', async () => {
    client.checkProvider.mockResolvedValueOnce({ installed: false, email: null });
    await setup();
    pick('ChatGPT');
    fireEvent.click(await screen.findByRole('button', { name: /^Get Codex/ }));
    expect(openExternal).toHaveBeenCalledWith(expect.stringMatching(/^https:\/\/developers\.openai\.com\//));
    fireEvent.click(screen.getByRole('button', { name: 'I installed it' }));
    expect(await screen.findByRole('button', { name: 'Use this account' })).toBeInTheDocument();
  });

  it('takes a command for any other AI', async () => {
    client.saveCommand.mockResolvedValue(testAccount({ id: 'c1', provider: 'command', email: null, connectors: [], command: 'my-ai "go"' }));
    await setup();
    pick('Another AI');
    fireEvent.change(screen.getByLabelText('Command'), { target: { value: 'my-ai "go"' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('my-ai "go"')).toBeInTheDocument();
    expect(client.saveCommand).toHaveBeenCalledWith(null, 'my-ai "go"');
  });
});

describe('an account', () => {
  const two = [testAccount({ connectors: [testConnector('Gmail'), testConnector('Slack'), testConnector('Linear', { ready: false })] })];

  it('has a switch per connector: off takes its rows away, on reads it again', async () => {
    const { feed, runRefresh } = await setup(two);
    await act(async () => { await feed.getState().setItems('gmail', [{ external_id: 'm', title: 'Sign' }], null); await feed.getState().setItems('slack', [{ external_id: 's', title: 'Reply' }], null); });
    fireEvent.click(screen.getByRole('switch', { name: 'Gmail' }));
    await waitFor(() => expect(feed.getState().items.map((i) => i.source)).toEqual(['slack']));
    expect(screen.getByRole('switch', { name: 'Gmail' })).not.toBeChecked();
    expect(runRefresh).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('switch', { name: 'Gmail' }));
    await waitFor(() => expect(runRefresh).toHaveBeenCalledWith('main'));
    expect(client.setConnector.mock.calls).toEqual([['main', 'Gmail', false], ['main', 'Gmail', true]]);
  });

  it('shows a connector that is not connected, which cannot be turned on', async () => {
    await setup(two);
    expect(screen.getByRole('switch', { name: 'Linear · not connected' })).toBeDisabled();
  });

  it('says how its last reading went, and what to do when nothing is on', async () => {
    const { feed } = await setup([testAccount()]);
    expect(screen.getByText('Ready')).toBeInTheDocument();
    act(() => feed.getState().setRun('main', { state: 'error', at: new Date().toISOString(), error: 'Timed out after 5 min' }));
    expect(screen.getByText('Could not read: Timed out after 5 min')).toBeInTheDocument();
    act(() => feed.getState().setAccounts([testAccount({ id: 'x', connectors: [] })]));
    expect(screen.getByText(/^Nothing to read yet/)).toBeInTheDocument();
  });

  it('signs in again when it is signed out, and reads right away', async () => {
    client.signInAgain.mockResolvedValue(testAccount());
    const { feed, runRefresh } = await setup([testAccount()]);
    expect(screen.queryByRole('button', { name: 'Sign in again' })).toBeNull();
    act(() => feed.getState().setRun('main', { state: 'error', at: new Date().toISOString(), error: 'Signed out: sign in again' }));
    expect(screen.getByText('Signed out: sign in again')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in again' }));
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    await waitFor(() => expect(runRefresh).toHaveBeenCalledWith('main'));
    expect(client.signInAgain).toHaveBeenCalledWith('main');
  });

  it('keeps its rows when it could not be removed', async () => {
    client.removeAccount.mockRejectedValue('The disk is full');
    const { feed } = await setup(two);
    await act(() => feed.getState().setItems('gmail', [{ external_id: 'm', title: 'Sign' }], null).then(() => {}));
    fireEvent.click(screen.getByRole('button', { name: 'More for Claude · maya@example.com' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Remove account' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The disk is full');
    expect(feed.getState().items).toHaveLength(1);
  });

  it('goes with its rows when removed', async () => {
    client.removeAccount.mockResolvedValue(undefined);
    const { feed } = await setup(two);
    await act(() => feed.getState().setItems('gmail', [{ external_id: 'm', title: 'Sign' }], null).then(() => {}));
    fireEvent.click(screen.getByRole('button', { name: 'More for Claude · maya@example.com' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Remove account' }));
    expect(await screen.findByText('No account yet')).toBeInTheDocument();
    await waitFor(() => expect(feed.getState().items).toEqual([]));
  });

  it('is read as often as the person says', async () => {
    client.setAiSettings.mockImplementation(async (intervalMin: number) => ({ endpoint: null, fullToken: '', intervalMin }));
    const { feed } = await setup(two);
    fireEvent.change(screen.getByLabelText('Read them every'), { target: { value: '30' } });
    await waitFor(() => expect(feed.getState().intervalMin).toBe(30));
    expect(client.setAiSettings).toHaveBeenCalledWith(30);
  });
});
