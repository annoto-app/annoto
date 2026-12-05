import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { UpdateClient } from '../../lib/updates/client';
import { NewerDataMessage } from './NewerDataMessage';

const client = (install: UpdateClient['install']): UpdateClient => ({ check: async () => null, install });
const TITLE = 'This data was saved by a newer Annoto';

describe('NewerDataMessage', () => {
  it('the desktop app offers the update, and shows it running', async () => {
    const install = vi.fn(() => new Promise<void>(() => {})); // restarts into the new version: never comes back
    render(<NewerDataMessage desktop client={client(install)} />);

    expect(screen.getByRole('alert')).toHaveTextContent(TITLE);
    expect(screen.getByRole('alert')).toHaveTextContent('This version has left them as they are.');
    fireEvent.click(screen.getByRole('button', { name: 'Update Annoto' }));

    expect(install).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(/Downloading the update/)).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('a failed update says why and can be tried again', async () => {
    const install = vi.fn().mockRejectedValueOnce('Stop the recording first, then update.');
    render(<NewerDataMessage desktop client={client(install)} />);

    fireEvent.click(screen.getByRole('button', { name: 'Update Annoto' }));

    expect(await screen.findByText('The update failed: Stop the recording first, then update.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('no newer version to install: says where to get it', async () => {
    render(<NewerDataMessage desktop client={client(async () => {})} />);

    fireEvent.click(screen.getByRole('button', { name: 'Update Annoto' }));

    expect(await screen.findByText(/No newer version was found/)).toHaveTextContent('github.com/annoto-app/annoto/releases');
  });

  it('the browser asks for the server to be updated, then a reload', () => {
    const reload = vi.fn();
    render(<NewerDataMessage desktop={false} reload={reload} />);

    expect(screen.getByRole('alert')).toHaveTextContent(TITLE);
    expect(screen.getByRole('alert')).toHaveTextContent('Update Annoto on your server');
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
