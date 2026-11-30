import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { JOINED_NOTICE_MS, SyncConnect } from './SyncConnect';
import type { DesktopSetup, MacStep } from '../../lib/sync/desktopSetup';
import type { SyncConfigBridge } from '../../lib/sync/desktopSync';
import type { StoredVault } from '../../lib/sync/keyStore';
import type { PendingVault } from '../../lib/sync/vault';
import { WrongSecretError } from '../../lib/sync/crypto';
import { BackupError } from '../../lib/sync/backup';

const VAULT = { vaultId: 'v1', deviceId: 'mac', keys: {} } as unknown as StoredVault;
const PASS = 'a long vault passphrase';
const URL = 'https://box.tail.ts.net';

function fakes({ url = URL as string | null, step = 'create' as MacStep } = {}) {
  let saved = url;
  const config: SyncConfigBridge = {
    get: vi.fn(async () => (saved ? { url: saved } : null)),
    connect: vi.fn(async (u: string) => {
      saved = u;
      return { status: 200, body: '{"rev":0,"vaultId":null}' };
    }),
    clear: vi.fn(async () => {
      saved = null;
    }),
  };
  const setup: DesktopSetup = {
    getVault: vi.fn(async () => null),
    step: vi.fn(async () => step),
    prepare: vi.fn(async () => ({ recoveryKey: 'RECOVERY-KEY', pending: { keyring: { vaultId: 'v1' } } as PendingVault })),
    commit: vi.fn(async () => VAULT),
    join: vi.fn(async () => VAULT),
    reconnect: vi.fn(async () => VAULT),
    eraseServerVault: vi.fn(async () => {}),
  };
  const start = vi.fn(async () => true);
  const restart = vi.fn();
  return { config, setup, start, restart };
}

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

function show(f: ReturnType<typeof fakes>) {
  render(<SyncConnect config={f.config} setup={f.setup} start={f.start} restart={f.restart} />);
}

describe('Settings › Sync on the Mac, before it syncs', () => {
  it('connects to a server, then offers what the server allows', async () => {
    const f = fakes({ url: null });
    show(f);
    await screen.findByLabelText('Server address');
    type('Server address', URL);
    type('Server password', 'the server password');
    fireEvent.click(await screen.findByRole('button', { name: 'Connect' }));
    expect(await screen.findByRole('heading', { name: 'Create the vault' })).toBeInTheDocument();
    expect(f.config.connect).toHaveBeenCalledWith(URL, 'the server password');
    expect(screen.getByText(URL)).toBeInTheDocument();
  });

  it('says why a connection failed: wrong password, unreachable, a bad address', async () => {
    const f = fakes({ url: null });
    show(f);
    await screen.findByLabelText('Server address');
    type('Server address', URL);
    type('Server password', 'wrong');
    vi.mocked(f.config.connect).mockResolvedValueOnce({ status: 401, body: 'Sign in' });
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    expect(await screen.findByText('Wrong server password.')).toBeInTheDocument();

    type('Server password', 'right');
    vi.mocked(f.config.connect).mockRejectedValueOnce("network: can't reach the server");
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    expect(await screen.findByText("Can't reach the server. Check the address and the connection.")).toBeInTheDocument();

    vi.mocked(f.config.connect).mockRejectedValueOnce("Use the server's https address");
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    expect(await screen.findByText("Use the server's https address")).toBeInTheDocument();
  });

  it('creates the vault from this Mac: passphrase, recovery key, then sync starts in place', async () => {
    const f = fakes({ step: 'create' });
    show(f);
    await screen.findByLabelText('Passphrase');
    type('Passphrase', PASS);
    type('Repeat passphrase', PASS);
    fireEvent.click(screen.getByRole('button', { name: 'Create vault' }));
    expect(await screen.findByText('RECOVERY-KEY')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('I saved it'));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(f.start).toHaveBeenCalled());
    expect(f.setup.commit).toHaveBeenCalled();
    expect(f.restart).not.toHaveBeenCalled();
  });

  it('says a copy of the notes is saved before creating; a copy that fails says nothing changed', async () => {
    const f = fakes({ step: 'create' });
    vi.mocked(f.setup.commit).mockRejectedValueOnce(new BackupError(new Error('disk full')));
    show(f);
    expect(await screen.findByText(/Annoto saves a copy of them beside annoto\.db first/)).toBeInTheDocument();
    type('Passphrase', PASS);
    type('Repeat passphrase', PASS);
    fireEvent.click(screen.getByRole('button', { name: 'Create vault' }));
    fireEvent.click(await screen.findByLabelText('I saved it'));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Could not save a copy of this computer's notes first, so nothing changed.");
    expect(f.start).not.toHaveBeenCalled();
  });

  it('a join whose copy fails says nothing changed', async () => {
    const f = fakes({ step: 'join' });
    vi.mocked(f.setup.join).mockRejectedValueOnce(new BackupError(new Error('disk full')));
    show(f);
    await screen.findByLabelText('Passphrase');
    type('Passphrase', PASS);
    fireEvent.click(screen.getByRole('button', { name: 'Join' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Could not save a copy of this computer's notes first, so nothing changed.");
  });

  it("refused: erasing the server's vault takes a typed confirmation, then offers create", async () => {
    const f = fakes({ step: 'refused' });
    show(f);
    fireEvent.click(await screen.findByRole('button', { name: "Erase the server's vault…" }));
    expect(screen.getByText(/Other devices that synced with it stop syncing and keep their own copy/)).toBeInTheDocument();
    const erase = screen.getByRole('button', { name: 'Erase vault' });
    expect(erase).toBeDisabled();
    type('Type erase to confirm', 'eras');
    expect(erase).toBeDisabled();
    type('Type erase to confirm', 'erase');
    vi.mocked(f.setup.step).mockResolvedValue('create');
    fireEvent.click(erase);
    expect(await screen.findByRole('heading', { name: 'Create the vault' })).toBeInTheDocument();
    expect(f.setup.eraseServerVault).toHaveBeenCalledTimes(1);
  });

  it('refused: Cancel erases nothing; a failed erase says why and stays', async () => {
    const f = fakes({ step: 'refused' });
    vi.mocked(f.setup.eraseServerVault).mockRejectedValueOnce(new Error('Sync POST /api/vault/erase failed: 409 '));
    show(f);
    fireEvent.click(await screen.findByRole('button', { name: "Erase the server's vault…" }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByLabelText('Type erase to confirm')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: "Erase the server's vault…" }));
    type('Type erase to confirm', 'erase');
    fireEvent.click(screen.getByRole('button', { name: 'Erase vault' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not erase the vault: Sync POST /api/vault/erase failed: 409');
    expect(screen.getByRole('heading', { name: 'This computer already has notes' })).toBeInTheDocument();
  });

  it("joins from an empty Mac, then says Annoto restarts to open the vault's notes", async () => {
    const f = fakes({ step: 'join' });
    show(f);
    await screen.findByLabelText('Passphrase');
    type('Passphrase', PASS);
    fireEvent.click(screen.getByRole('button', { name: 'Join' }));
    expect(await screen.findByRole('heading', { name: 'This computer joined the vault' })).toBeInTheDocument();
    expect(f.restart).not.toHaveBeenCalled(); // the notice is read first
    await waitFor(() => expect(f.restart).toHaveBeenCalled(), { timeout: JOINED_NOTICE_MS + 1000 });
    expect(f.setup.join).toHaveBeenCalledWith(PASS);
    expect(f.start).not.toHaveBeenCalled();
  });

  it('a join cut short is finished with the passphrase, then Annoto restarts', async () => {
    const f = fakes({ step: 'resume' });
    show(f);
    await screen.findByLabelText('Passphrase');
    type('Passphrase', PASS);
    fireEvent.click(screen.getByRole('button', { name: 'Reconnect' }));
    await waitFor(() => expect(f.restart).toHaveBeenCalled(), { timeout: JOINED_NOTICE_MS + 1000 });
    expect(f.setup.reconnect).toHaveBeenCalledWith(PASS);
  });

  it('sync that does not start says so and offers a restart', async () => {
    const f = fakes({ step: 'reconnect' });
    f.start.mockRejectedValueOnce(new Error('IndexedDB unavailable'));
    show(f);
    await screen.findByLabelText('Passphrase');
    type('Passphrase', PASS);
    fireEvent.click(screen.getByRole('button', { name: 'Reconnect' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Sync did not start: IndexedDB unavailable');
    fireEvent.click(screen.getByRole('button', { name: 'Restart Annoto' }));
    expect(f.restart).toHaveBeenCalled();
  });

  it('reconnects to the vault this Mac belongs to; a wrong passphrase says so and starts nothing', async () => {
    const f = fakes({ step: 'reconnect' });
    vi.mocked(f.setup.reconnect).mockRejectedValueOnce(new WrongSecretError());
    show(f);
    await screen.findByLabelText('Passphrase');
    type('Passphrase', 'not it at all');
    fireEvent.click(screen.getByRole('button', { name: 'Reconnect' }));
    expect(await screen.findByText('Wrong passphrase. Try again.')).toBeInTheDocument();
    expect(f.start).not.toHaveBeenCalled();

    type('Passphrase', PASS);
    fireEvent.click(screen.getByRole('button', { name: 'Reconnect' }));
    await waitFor(() => expect(f.start).toHaveBeenCalled());
    expect(f.restart).not.toHaveBeenCalled();
    expect(f.setup.join).not.toHaveBeenCalled();
  });

  it('refuses a join on a Mac with notes and says how to sync them', async () => {
    show(fakes({ step: 'refused' }));
    expect(await screen.findByRole('heading', { name: 'This computer already has notes' })).toBeInTheDocument();
    expect(screen.getByText(/connect to a server with no vault yet, or erase this server's vault/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Passphrase')).not.toBeInTheDocument();
  });

  it('refused: another server is one of the two ways on, offered once, in the message', async () => {
    const f = fakes({ step: 'refused' });
    show(f);
    await screen.findByRole('heading', { name: 'This computer already has notes' });
    const another = screen.getAllByRole('button', { name: 'Use another server' });
    expect(another).toHaveLength(1);
    expect(another[0].closest('.setup-row')).toBeNull();
    fireEvent.click(another[0]);
    expect(await screen.findByLabelText('Server address')).toBeInTheDocument();
    expect(f.config.clear).toHaveBeenCalled();
  });

  it('tells the two secrets apart: the server password first, the vault passphrase next', async () => {
    const f = fakes({ url: null });
    show(f);
    expect(await screen.findByText('The ANNOTO_PASSWORD the server runs with. The vault passphrase comes next.')).toBeInTheDocument();
  });

  it('another server: forgets the login and asks again', async () => {
    const f = fakes({ step: 'join' });
    show(f);
    fireEvent.click(await screen.findByRole('button', { name: 'Use another server' }));
    expect(await screen.findByLabelText('Server address')).toBeInTheDocument();
    expect(f.config.clear).toHaveBeenCalled();
  });

  it('an unreachable server offers to try again', async () => {
    const f = fakes({ step: 'join' });
    vi.mocked(f.setup.step).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    show(f);
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'Join the vault' })).toBeInTheDocument();
  });
});
