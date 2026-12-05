import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ChangePassphrase } from './ChangePassphrase';
import { WrongSecretError } from '../../lib/sync/crypto';
import { PassphraseChangedElsewhereError } from '../../lib/sync/vault';

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const NEXT = 'a brand new long passphrase';

function fill(current = 'the current passphrase') {
  fireEvent.click(screen.getByRole('button', { name: 'Change passphrase' }));
  type('Current passphrase', current);
  type('New passphrase', NEXT);
  type('Repeat new passphrase', NEXT);
}

describe('ChangePassphrase', () => {
  it('changes the passphrase and says the other devices keep syncing', async () => {
    const change = vi.fn(async () => {});
    render(<ul><ChangePassphrase change={change} /></ul>);
    fill();
    fireEvent.click(screen.getByRole('button', { name: 'Save passphrase' }));
    expect(await screen.findByText(/Passphrase changed/)).toBeInTheDocument();
    expect(change).toHaveBeenCalledWith('the current passphrase', NEXT);
    expect(screen.queryByLabelText('Current passphrase')).not.toBeInTheDocument();
  });

  it('a wrong current passphrase, or a change made elsewhere first, says so and keeps the form', async () => {
    const change = vi.fn<(c: string, n: string) => Promise<void>>()
      .mockRejectedValueOnce(new WrongSecretError())
      .mockRejectedValueOnce(new PassphraseChangedElsewhereError());
    render(<ul><ChangePassphrase change={change} /></ul>);
    fill('wrong one entirely');
    fireEvent.click(screen.getByRole('button', { name: 'Save passphrase' }));
    expect(await screen.findByText('The current passphrase is wrong.')).toBeInTheDocument();

    type('Current passphrase', 'the current passphrase');
    fireEvent.click(screen.getByRole('button', { name: 'Save passphrase' }));
    expect(await screen.findByText(/changed on another device/)).toBeInTheDocument();
    expect(screen.getByLabelText('New passphrase')).toBeInTheDocument();
  });

  it('a short or mismatched new passphrase cannot be saved', () => {
    render(<ul><ChangePassphrase change={vi.fn()} /></ul>);
    fireEvent.click(screen.getByRole('button', { name: 'Change passphrase' }));
    type('Current passphrase', 'the current passphrase');
    type('New passphrase', 'short');
    type('Repeat new passphrase', 'short');
    expect(screen.getByRole('button', { name: 'Save passphrase' })).toBeDisabled();
    type('New passphrase', NEXT);
    type('Repeat new passphrase', `${NEXT}x`);
    expect(screen.getByRole('button', { name: 'Save passphrase' })).toBeDisabled();
  });
});
