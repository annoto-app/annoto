import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { DatabaseBusyError } from '../../lib/db/wasm/wasmClient';
import { BootError } from './BootError';

describe('BootError', () => {
  it('says any failure in its own words, where to get help, and offers a new start', () => {
    const reload = vi.fn();
    render(<BootError error={new Error('unable to open database file')} reload={reload} />);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent("Annoto couldn't start");
    expect(alert).toHaveTextContent('unable to open database file. If it keeps happening, tell us at github.com/annoto-app/annoto/issues.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('keeps the known failures as they are', () => {
    render(<BootError error={new DatabaseBusyError()} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Annoto is already open in another tab');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
