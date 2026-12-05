import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Select } from './Select';

describe('Select', () => {
  it('is a native select with its label, value and change, drawn with a chevron', () => {
    const onChange = vi.fn();
    const { container } = render(
      <Select aria-label="Operator" value="is" onChange={(e) => onChange(e.target.value)}>
        <option value="is">is</option>
        <option value="is_not">is not</option>
      </Select>,
    );
    const select = screen.getByRole('combobox', { name: 'Operator' });
    expect(select).toHaveValue('is');
    fireEvent.change(select, { target: { value: 'is_not' } });
    expect(onChange).toHaveBeenCalledWith('is_not');
    expect(container.querySelector('.an-select svg')).toHaveAttribute('aria-hidden', 'true');
  });

  it('takes the control heights: md by default, sm in a row of controls; className sizes the wrapper', () => {
    const { container } = render(
      <>
        <Select aria-label="Target type"><option>Book</option></Select>
        <Select aria-label="Property" size="sm" className="wide" disabled><option>State</option></Select>
      </>,
    );
    const [md, sm] = [...container.querySelectorAll('.an-select')];
    expect(md).not.toHaveClass('an-select--sm');
    expect(sm).toHaveClass('an-select--sm', 'wide');
    expect(screen.getByRole('combobox', { name: 'Property' })).toBeDisabled();
  });
});
