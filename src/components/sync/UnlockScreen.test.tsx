import { afterEach, describe, it, expect, vi } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { UnlockScreen, type UnlockActions } from './UnlockScreen';
import { DamagedKeyringError, WrongSecretError } from '../../lib/sync/crypto';
import type { StoredVault } from '../../lib/sync/keyStore';
import type { Keyring } from '../../lib/sync/protocol';
import { VaultExistsError, type PendingVault } from '../../lib/sync/vault';

const KEYRING = { vaultId: 'v1' } as Keyring;
const VAULT = { vaultId: 'v1', deviceId: 'd1', keys: {} } as unknown as StoredVault;
const PENDING = { keyring: KEYRING } as unknown as PendingVault;
const PASS = 'a long vault passphrase';

function actions(over: Partial<UnlockActions> = {}): UnlockActions {
  return {
    getVault: vi.fn(async () => KEYRING),
    join: vi.fn(async () => VAULT),
    prepare: vi.fn(async () => ({ recoveryKey: 'ABCD-EFGH-1234', pending: PENDING })),
    commit: vi.fn(async () => VAULT),
    ...over,
  };
}
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const FRESH_NOTE = "A device that already has notes can't join this vault later.";

/** An empty server asks first where the notes are; this answers "nowhere yet" and waits for the create form. */
async function startFresh() {
  fireEvent.click(await screen.findByRole('button', { name: 'No, start fresh here' }));
  await screen.findByText(FRESH_NOTE);
}

/** The create screen, up to the recovery key. */
async function toRecoveryKey(a = actions({ getVault: vi.fn(async () => null) })) {
  render(<UnlockScreen actions={a} onJoined={vi.fn()} onCreated={vi.fn()} />);
  await startFresh();
  type('Passphrase', PASS);
  type('Repeat passphrase', PASS);
  fireEvent.click(screen.getByRole('button', { name: 'Create vault' }));
  await screen.findByText('ABCD-EFGH-1234');
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('UnlockScreen', () => {
  it('joins with the right passphrase and reports the vault', async () => {
    const a = actions();
    const onJoined = vi.fn();
    render(<UnlockScreen actions={a} onJoined={onJoined} onCreated={vi.fn()} />);
    await screen.findByLabelText('Passphrase');
    type('Passphrase', PASS);
    fireEvent.click(screen.getByRole('button', { name: 'Unlock' }));
    await waitFor(() => expect(onJoined).toHaveBeenCalledWith(VAULT));
    expect(a.join).toHaveBeenCalledWith(PASS);
  });

  it('a wrong passphrase shows an error and allows another try', async () => {
    const join = vi.fn().mockRejectedValueOnce(new WrongSecretError()).mockResolvedValueOnce(VAULT);
    const onJoined = vi.fn();
    render(<UnlockScreen actions={actions({ join })} onJoined={onJoined} onCreated={vi.fn()} />);
    await screen.findByLabelText('Passphrase');
    type('Passphrase', 'wrong wrong wrong');
    fireEvent.click(screen.getByRole('button', { name: 'Unlock' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/wrong passphrase/i);
    expect(onJoined).not.toHaveBeenCalled();
    expect((screen.getByLabelText('Passphrase') as HTMLInputElement).value).toBe('');
    type('Passphrase', PASS);
    fireEvent.click(screen.getByRole('button', { name: 'Unlock' }));
    await waitFor(() => expect(onJoined).toHaveBeenCalledWith(VAULT));
  });

  it('with no vault it asks first whether the notes are already on another device', async () => {
    render(<UnlockScreen actions={actions({ getVault: vi.fn(async () => null) })} onJoined={vi.fn()} onCreated={vi.fn()} />);
    expect(await screen.findByRole('heading', { name: 'Set up sync' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Yes, they're on another device" })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create vault' })).not.toBeInTheDocument();
  });

  it('notes on another device: says to create the vault there; Check again unlocks once it exists', async () => {
    const getVault = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValue(KEYRING);
    render(<UnlockScreen actions={actions({ getVault })} onJoined={vi.fn()} onCreated={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: "Yes, they're on another device" }));
    expect(screen.getByRole('heading', { name: 'Create the vault there' })).toBeInTheDocument();
    expect(screen.getByText(/Settings › Sync/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(await screen.findByRole('status')).toHaveTextContent('No vault yet.');
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(await screen.findByRole('button', { name: 'Unlock' })).toBeInTheDocument();
  });

  it('Back from the create-it-there step asks again', async () => {
    render(<UnlockScreen actions={actions({ getVault: vi.fn(async () => null) })} onJoined={vi.fn()} onCreated={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: "Yes, they're on another device" }));
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('heading', { name: 'Set up sync' })).toBeInTheDocument();
  });

  it('with no vault it offers create, requires matching passphrases of 12+ characters, and shows the recovery key before continuing', async () => {
    const a = actions({ getVault: vi.fn(async () => null) });
    const onCreated = vi.fn();
    render(<UnlockScreen actions={a} onJoined={vi.fn()} onCreated={onCreated} />);
    await startFresh();
    const create = screen.getByRole('button', { name: 'Create vault' });
    type('Passphrase', 'short');
    type('Repeat passphrase', 'short');
    expect(create).toBeDisabled();
    type('Passphrase', PASS);
    type('Repeat passphrase', PASS + 'x');
    expect(create).toBeDisabled();
    type('Repeat passphrase', PASS);
    expect(create).toBeEnabled();
    fireEvent.click(create);
    expect(await screen.findByText('ABCD-EFGH-1234')).toBeInTheDocument();
    expect(a.prepare).toHaveBeenCalledWith(PASS);
    expect(a.commit).not.toHaveBeenCalled();
    const go = screen.getByRole('button', { name: 'Continue' });
    expect(go).toBeDisabled();
    expect(onCreated).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText('I saved it'));
    expect(go).toBeEnabled();
    fireEvent.click(go);
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(a.commit).toHaveBeenCalledWith(PENDING);
    expect(onCreated).toHaveBeenCalledWith(VAULT, 'ABCD-EFGH-1234');
  });

  it('warns next to the length rule that a weak passphrase can be guessed offline (M3, spec §6)', async () => {
    render(<UnlockScreen actions={actions({ getVault: vi.fn(async () => null) })} onJoined={vi.fn()} onCreated={vi.fn()} />);
    await startFresh();
    expect(
      screen.getByText("At least 12 characters. A weak passphrase can be guessed offline by anyone who gets the server's files."),
    ).toBeInTheDocument();
  });

  it('the recovery key gets focus on its heading, and a Copy button that says when it copied (#33)', async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    await toRecoveryKey();
    expect(screen.getByRole('heading', { name: 'Save your recovery key' })).toHaveFocus();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    });
    expect(writeText).toHaveBeenCalledWith('ABCD-EFGH-1234');
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Recovery key copied');
  });

  it('the recovery key heading has focus the moment the key shows, even on a slow machine', async () => {
    // Every slice of React's scheduler overruns its 5ms frame, as on a loaded CI runner: an effect
    // that ran a task after the commit would leave focus on the body when the key appears.
    let t = performance.now();
    const slow = vi.spyOn(performance, 'now').mockImplementation(() => (t += 20));
    try {
      await toRecoveryKey();
      expect(screen.getByRole('heading', { name: 'Save your recovery key' })).toHaveFocus();
    } finally {
      slow.mockRestore();
    }
  });

  it('a copy the browser refuses says to copy the key by hand (#33)', async () => {
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: vi.fn(async () => Promise.reject(new Error('denied'))) } });
    await toRecoveryKey();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    });
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't copy it. Select the key and copy it.");
  });

  it('fills the small screen with the dynamic viewport, so Continue stays above the toolbar (#33)', () => {
    const css = readFileSync(join(process.cwd(), 'src/components/sync/unlock.css'), 'utf8');
    expect(css).toMatch(/\.unlock \{[^}]*min-height: 100dvh/);
  });

  it('a network failure shows Try again, which retries', async () => {
    const getVault = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(KEYRING);
    render(<UnlockScreen actions={actions({ getVault })} onJoined={vi.fn()} onCreated={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByLabelText('Passphrase')).toBeInTheDocument();
    expect(getVault).toHaveBeenCalledTimes(2);
  });

  it('counts code points after NFC, so 6 emoji are too short', async () => {
    render(<UnlockScreen actions={actions({ getVault: vi.fn(async () => null) })} onJoined={vi.fn()} onCreated={vi.fn()} />);
    await startFresh();
    const six = '😀😀😀😀😀😀';
    type('Passphrase', six);
    type('Repeat passphrase', six);
    expect(screen.getByRole('button', { name: 'Create vault' })).toBeDisabled();
    const twelve = six + six;
    type('Passphrase', twelve);
    type('Repeat passphrase', twelve);
    expect(screen.getByRole('button', { name: 'Create vault' })).toBeEnabled();
  });

  it('treats passphrases typed in different normalization forms as matching', async () => {
    const a = actions({ getVault: vi.fn(async () => null) });
    render(<UnlockScreen actions={a} onJoined={vi.fn()} onCreated={vi.fn()} />);
    await startFresh();
    const nfc = 'caf\u00e9 caf\u00e9 caf\u00e9';
    const nfd = nfc.normalize('NFD');
    expect(nfd).not.toBe(nfc);
    type('Passphrase', nfd);
    type('Repeat passphrase', nfc);
    const create = screen.getByRole('button', { name: 'Create vault' });
    expect(create).toBeEnabled();
    fireEvent.click(create);
    await screen.findByText('ABCD-EFGH-1234');
  });

  it('tells the vault passphrase from the server password', async () => {
    render(<UnlockScreen actions={actions()} onJoined={vi.fn()} onCreated={vi.fn()} />);
    expect(await screen.findByText('Not the server password: the one chosen when the vault was created.')).toBeInTheDocument();
  });

  it('asks for a create passphrase other than the server password, which the server knows', async () => {
    render(<UnlockScreen actions={actions({ getVault: vi.fn(async () => null) })} onJoined={vi.fn()} onCreated={vi.fn()} />);
    await startFresh();
    expect(screen.getByText(/Make it different from the server password, which the server knows\./)).toBeInTheDocument();
  });

  it('a damaged keyring shows its own message', async () => {
    const join = vi.fn().mockRejectedValue(new DamagedKeyringError());
    render(<UnlockScreen actions={actions({ join })} onJoined={vi.fn()} onCreated={vi.fn()} />);
    await screen.findByLabelText('Passphrase');
    type('Passphrase', PASS);
    fireEvent.click(screen.getByRole('button', { name: 'Unlock' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/looks damaged/i);
  });

  it('submitting twice calls join once', async () => {
    let release: (v: StoredVault) => void = () => {};
    const join = vi.fn(() => new Promise<StoredVault>((r) => { release = r; }));
    const onJoined = vi.fn();
    render(<UnlockScreen actions={actions({ join })} onJoined={onJoined} onCreated={vi.fn()} />);
    await screen.findByLabelText('Passphrase');
    type('Passphrase', PASS);
    const form = screen.getByRole('button', { name: 'Unlock' }).closest('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(join).toHaveBeenCalledTimes(1);
    release(VAULT);
    await waitFor(() => expect(onJoined).toHaveBeenCalledTimes(1));
  });

  async function toRecovery(a: UnlockActions, onCreated = vi.fn()) {
    render(<UnlockScreen actions={a} onJoined={vi.fn()} onCreated={onCreated} />);
    await startFresh();
    type('Passphrase', PASS);
    type('Repeat passphrase', PASS);
    fireEvent.click(screen.getByRole('button', { name: 'Create vault' }));
    await screen.findByText('ABCD-EFGH-1234');
    fireEvent.click(screen.getByLabelText('I saved it'));
    return onCreated;
  }

  it('commit finding a vault moves to unlock with a message', async () => {
    const commit = vi.fn().mockRejectedValue(new VaultExistsError());
    const onCreated = await toRecovery(actions({ getVault: vi.fn(async () => null), commit }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText('A vault already exists on this server. Unlock it with its passphrase.')).toBeInTheDocument();
    expect(screen.getByLabelText('Passphrase')).toBeInTheDocument();
    expect(onCreated).not.toHaveBeenCalled();
  });

  it('another commit failure shows an error and Continue retries', async () => {
    const commit = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(VAULT);
    const onCreated = await toRecovery(actions({ getVault: vi.fn(async () => null), commit }));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/could not finish/i);
    expect(screen.getByText('ABCD-EFGH-1234')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(VAULT, 'ABCD-EFGH-1234'));
    expect(commit).toHaveBeenCalledTimes(2);
  });
});
