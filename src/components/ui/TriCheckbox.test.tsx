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

  it('in progress with to-dos of its own, shows and says how many are done; not once it is done itself', () => {
    const progress = { done: 1, total: 4 };
    const { container, rerender } = render(<TriCheckbox state="doing" onCycle={() => {}} ariaLabel="Website relaunch" progress={progress} />);
    expect(screen.getByRole('checkbox', { name: 'Website relaunch, 1 of 4 to-dos done' })).toBePartiallyChecked();
    expect(container.querySelector('.ring')).toHaveStyle({ '--part': '0.25' });
    rerender(<TriCheckbox state="done" onCycle={() => {}} ariaLabel="Website relaunch" progress={progress} />);
    expect(screen.getByRole('checkbox', { name: 'Website relaunch' })).toBeChecked();
    expect(container.querySelector('.ring')).toBeNull();
  });

  it('wraps in a span with class an-tri', () => {
    const { container } = render(<TriCheckbox state="open" onCycle={() => {}} />);
    expect(container.querySelector('.an-tri')).not.toBeNull();
  });
});
