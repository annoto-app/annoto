import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { EmptyState } from './EmptyState';
import { Button } from './Button';

describe('EmptyState', () => {
  it('shows its title, hint and action, with the icon hidden from screen readers', () => {
    const onAdd = vi.fn();
    const { container } = render(
      <EmptyState icon={<svg data-testid="ic" />} title="No backlinks yet" hint="Link here from another note."
        action={<Button size="sm" onClick={onAdd}>Add</Button>} />,
    );
    expect(screen.getByText('No backlinks yet')).toBeInTheDocument();
    expect(screen.getByText('Link here from another note.')).toBeInTheDocument();
    expect(screen.getByTestId('ic').closest('.an-empty__ic')).toHaveAttribute('aria-hidden', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(onAdd).toHaveBeenCalledOnce();
    expect(container.firstElementChild).toHaveClass('an-empty');
  });

  it('leaves out the hint and the action row when there are none', () => {
    const { container } = render(<EmptyState icon={null} title="Nothing matches yet" />);
    expect(container.querySelector('.an-empty__hint')).toBeNull();
    expect(container.querySelector('.an-empty__action')).toBeNull();
  });

  it('takes its size, frame and tone as classes, and passes other attributes on', () => {
    const { container } = render(<EmptyState icon={null} title="Inbox zero" size="page" framed tone="success" role="status" className="extra" />);
    const root = container.firstElementChild!;
    expect(root).toHaveClass('an-empty', 'an-empty--page', 'an-empty--framed', 'an-empty--success', 'extra');
    expect(root).toHaveAttribute('role', 'status');
  });
});
