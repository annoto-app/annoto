import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { UpdateClient } from '../../lib/updates/client';
import { NewerDataMessage } from './NewerDataMessage';

const client = (patch: Partial<UpdateClient>): UpdateClient => ({ check: async () => '9.0.0', download: async () => {}, restart: async () => {}, ...patch });
const TITLE = 'This data was saved by a newer Annoto';

describe('NewerDataMessage', () => {
  it('the desktop app offers the update, and shows it running', async () => {
    const restart = vi.fn(() => new Promise<void>(() => {})); // restarts into the new version: never comes back
    render(<NewerDataMessage desktop client={client({ restart })} />);

    expect(screen.getByRole('alert')).toHaveTextContent(TITLE);
    expect(screen.getByRole('alert')).toHaveTextContent('This version has left them as they are.');
    fireEvent.click(screen.getByRole('button', { name: 'Update Annoto' }));

    expect(await screen.findByText(/Downloading the update/)).toBeInTheDocument();
    await waitFor(() => expect(restart).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('a failed update says why and can be tried again', async () => {
    const restart = vi.fn().mockRejectedValueOnce('Stop the recording first, then update.');
    render(<NewerDataMessage desktop client={client({ restart })} />);

    fireEvent.click(screen.getByRole('button', { name: 'Update Annoto' }));

    expect(await screen.findByText('The update failed: Stop the recording first, then update.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('no newer version to install: says where to get it', async () => {
    render(<NewerDataMessage desktop client={client({ check: async () => null })} />);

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
