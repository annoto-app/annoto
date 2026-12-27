import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { NavProvider, useNav } from '../../stores/NavContext';
import type { ViewTarget } from '../../lib/nav/target';
import type { AiSettingsView } from '../../lib/ai/client';
import type { AiChange } from '../../lib/db/AiChangeRepo';
import { ConnectAiSettings } from './ConnectAiPanel';

const client = vi.hoisted(() => ({ getAiSettings: vi.fn(), regenerateTokens: vi.fn() }));
vi.mock('../../lib/ai/client', () => client);

const SETTINGS: AiSettingsView = { endpoint: 'http://127.0.0.1:47821/mcp', fullToken: 'a'.repeat(60) + 'f00d', intervalMin: 15 };

let target: ViewTarget | null = null;
function NavProbe() { target = useNav().currentTarget; return null; }

const show = (newestChange?: AiChange) => render(<NavProvider><NavProbe /><ConnectAiSettings newestChange={newestChange} /></NavProvider>);
const setUp = async () => fireEvent.click(await screen.findByRole('button', { name: 'Set up' }));

beforeEach(() => {
  client.getAiSettings.mockResolvedValue(SETTINGS);
  client.regenerateTokens.mockResolvedValue({ ...SETTINGS, fullToken: 'c'.repeat(60) + 'beef' });
  Object.assign(navigator, { clipboard: { writeText: vi.fn(async () => {}) } });
});

describe('ConnectAiSettings', () => {
  it('keeps the technical part folded; open, it masks the token and copies the Claude Code command', async () => {
    show();
    const button = await screen.findByRole('button', { name: 'Set up' });
    expect(screen.queryByText(SETTINGS.endpoint!)).toBeNull();
    fireEvent.click(button);
    expect(screen.getByText(SETTINGS.endpoint!)).toBeInTheDocument();
    expect(screen.queryByText(SETTINGS.fullToken)).toBeNull();
    expect(screen.getByText(/f00d$/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /copy claude code command/i }));
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith(expect.stringContaining(`Bearer ${SETTINGS.fullToken}`)));
  });

  it('offers the config any client takes first', async () => {
    const { container } = show();
    await setUp();
    expect(container.querySelector('.connect-ai__snippet-head span')).toHaveTextContent(/any mcp client/i);
  });

  it('regenerates the token and shows the new one', async () => {
    show();
    await setUp();
    fireEvent.click(screen.getByRole('button', { name: 'Regenerate token' }));
    expect(await screen.findByText(/beef$/)).toBeInTheDocument();
    expect(screen.getByText('New token: update every connected app')).toBeInTheDocument();
  });

  it('says so when the connection is not running, with nothing to set up', async () => {
    client.getAiSettings.mockResolvedValue({ ...SETTINGS, endpoint: null });
    show();
    expect(await screen.findByText(/connection isn't running/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Set up' })).toBeNull();
  });

  it('settings that cannot be read say so, and Try again reads them again', async () => {
    client.getAiSettings.mockRejectedValueOnce(new Error('database is locked'));
    show();
    expect(await screen.findByText("Couldn't read the AI settings")).toBeInTheDocument();
    expect(screen.getByText('database is locked')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: 'Set up' })).toBeInTheDocument();
  });

  it('says which app last changed a note', async () => {
    show({ id: 1, at: new Date(Date.now() - 5 * 60_000).toISOString(), client: 'Test client', action: 'append', objectId: 'x', title: 'Garden plan', detail: null, undoneAt: null });
    expect(await screen.findByText('Test client changed a note 5 min ago')).toBeInTheDocument();
  });

  it('sends whoever only wants the Home filled to the accounts', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'add an account in Home' }));
    expect(target).toEqual({ kind: 'settings', section: 'home' });
  });
});
