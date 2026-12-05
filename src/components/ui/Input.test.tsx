import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Input, Textarea } from './Input';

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

describe('Textarea', () => {
  it('takes the Input\'s label, hint and error: labelled, described, invalid when it has an error', () => {
    render(<Textarea label="Refresh command" hint="Any AI command-line tool." error="Too long." rows={3} />);
    const field = screen.getByLabelText('Refresh command');
    expect(field.tagName).toBe('TEXTAREA');
    expect(field).toHaveClass('an-textarea');
    expect(field).toHaveAccessibleDescription('Any AI command-line tool. Too long.');
    expect(field).toHaveAttribute('aria-invalid', 'true');
  });

  it('alone it is only the box, keeps a given id, and adds its own class to the caller\'s', () => {
    const { container } = render(<Textarea id="cmd" aria-label="Command" className="mono" />);
    const field = screen.getByLabelText('Command');
    expect(container.firstElementChild).toBe(field);
    expect(field).toHaveAttribute('id', 'cmd');
    expect(field).toHaveClass('an-textarea', 'mono');
    expect(field).not.toHaveAttribute('aria-invalid');
  });
});
