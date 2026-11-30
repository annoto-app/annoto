import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Input } from './Input';

describe('Input', () => {
  it('keeps the hint beside an error, and both describe the field', () => {
    render(<Input label="Passphrase" hint="At least 12 characters." error="Use at least 12 characters." />);
    const field = screen.getByLabelText('Passphrase');
    expect(screen.getByText('At least 12 characters.')).toBeInTheDocument();
    expect(screen.getByText('Use at least 12 characters.')).toBeInTheDocument();
    expect(field).toHaveAccessibleDescription('At least 12 characters. Use at least 12 characters.');
    expect(field).toHaveAttribute('aria-invalid', 'true');
  });

  it('a field without an error is not invalid and is described by its hint', () => {
    render(<Input label="Name" hint="As it shows in the sidebar." />);
    const field = screen.getByLabelText('Name');
    expect(field).toHaveAccessibleDescription('As it shows in the sidebar.');
    expect(field).not.toHaveAttribute('aria-invalid');
  });
});
