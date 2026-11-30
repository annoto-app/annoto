import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { BootMessage } from './BootMessage';

describe('BootMessage', () => {
  it('a failure that a new start can fix offers its button (I6, M6)', () => {
    const retry = vi.fn();
    render(
      <BootMessage
        alert
        title="Couldn't reach your server"
        detail="What arrived is kept; try again when you're online."
        action={{ label: 'Try again', onClick: retry }}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't reach your server");
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('a line of progress has no button', () => {
    render(<BootMessage title="Opening your notes…" detail="12 notes received" />);
    expect(screen.getByRole('status')).toHaveTextContent('12 notes received');
    expect(screen.queryByRole('button')).toBeNull();
  });
});
