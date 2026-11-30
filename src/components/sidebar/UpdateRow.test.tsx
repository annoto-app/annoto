import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { UpdateRow } from './UpdateRow';
import type { UpdateClient } from '../../lib/updates/client';

const client = (patch: Partial<UpdateClient>): UpdateClient => ({ check: async () => null, install: async () => {}, ...patch });

describe('sidebar update row', () => {
  it('shows nothing when Annoto is up to date', async () => {
    const check = vi.fn(async () => null);
    const { container } = render(<UpdateRow client={client({ check })} />);
    await waitFor(() => expect(check).toHaveBeenCalledTimes(1));
    expect(container).toBeEmptyDOMElement();
  });

  it('shows nothing when the check fails (offline at launch)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { container } = render(<UpdateRow client={client({ check: async () => { throw new Error('offline'); } })} />);
    await waitFor(() => expect(warn).toHaveBeenCalledWith('Update check failed:', 'offline'));
    expect(container).toBeEmptyDOMElement();
    warn.mockRestore();
  });

  it('offers the newer version and installs it on click', async () => {
    let finish: () => void = () => {};
    const install = vi.fn(() => new Promise<void>((r) => { finish = r; }));
    render(<UpdateRow client={client({ check: async () => '0.2.0', install })} />);
    fireEvent.click(await screen.findByRole('button', { name: /Update to 0.2.0/ }));
    expect(install).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: /Updating/ })).toBeDisabled();
    finish();
  });

  it('says why an install failed and lets the person try again', async () => {
    const install = vi.fn().mockRejectedValueOnce('Stop the recording first, then update.').mockResolvedValueOnce(undefined);
    render(<UpdateRow client={client({ check: async () => '0.2.0', install })} />);
    fireEvent.click(await screen.findByRole('button', { name: /Update to 0.2.0/ }));
    const retry = await screen.findByRole('button', { name: /Update failed: Stop the recording first, then update. Try again/ });
    fireEvent.click(retry);
    expect(install).toHaveBeenCalledTimes(2);
  });
});
