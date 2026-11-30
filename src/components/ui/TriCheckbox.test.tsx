import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { TriCheckbox } from './TriCheckbox';

describe('TriCheckbox', () => {
  it('renders done as checked', () => {
    render(<TriCheckbox state="done" onCycle={() => {}} label="x" />);
    expect(screen.getByRole('checkbox')).toBeChecked();
  });

  it('renders doing as indeterminate', () => {
    render(<TriCheckbox state="doing" onCycle={() => {}} label="x" />);
    expect((screen.getByRole('checkbox') as HTMLInputElement).indeterminate).toBe(true);
  });

  it('renders open as unchecked and not indeterminate', () => {
    render(<TriCheckbox state="open" onCycle={() => {}} label="x" />);
    const cb = screen.getByRole('checkbox') as HTMLInputElement;
    expect(cb).not.toBeChecked();
    expect(cb.indeterminate).toBe(false);
  });

  it('click calls onCycle once', () => {
    const onCycle = vi.fn();
    render(<TriCheckbox state="open" onCycle={onCycle} label="task" />);
    fireEvent.click(screen.getByRole('checkbox'));
    expect(onCycle).toHaveBeenCalledTimes(1);
  });

  it('label strikes only when done', () => {
    const { rerender } = render(<TriCheckbox state="done" onCycle={() => {}} label="task" />);
    const label = screen.getByText('task');
    expect(label.closest('label')).toHaveClass('an-check--done');

    rerender(<TriCheckbox state="doing" onCycle={() => {}} label="task" />);
    expect(label.closest('label')).not.toHaveClass('an-check--done');

    rerender(<TriCheckbox state="open" onCycle={() => {}} label="task" />);
    expect(label.closest('label')).not.toHaveClass('an-check--done');
  });

  it('wraps in a span with class an-tri', () => {
    const { container } = render(<TriCheckbox state="open" onCycle={() => {}} />);
    expect(container.querySelector('.an-tri')).not.toBeNull();
  });
});
