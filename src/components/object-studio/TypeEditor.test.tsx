import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import type { ObjectType } from '../../types/domain';
import { TypeEditor } from './TypeEditor';

function custom(): ObjectType {
  return { id: 't1', name: 'Book', icon: '📕', color: null, isBuiltin: false, properties: [], createdAt: 'x', updatedAt: 'x' };
}
function builtin(): ObjectType {
  return { id: 'p', name: 'Page', icon: '📄', color: null, isBuiltin: true, properties: [], createdAt: 'x', updatedAt: 'x' };
}

describe('TypeEditor', () => {
  it('adds a property and saves the draft', () => {
    const onSave = vi.fn();
    render(<TypeEditor type={custom()} objectTypes={[]} onSave={onSave} onDelete={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /add property/i }));
    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    const arg = onSave.mock.calls[0][0];
    expect(arg.properties).toHaveLength(1);
    expect(arg.name).toBe('Book');
  });

  it('renames the type before saving', () => {
    const onSave = vi.fn();
    render(<TypeEditor type={custom()} objectTypes={[]} onSave={onSave} onDelete={() => {}} />);
    fireEvent.change(screen.getByLabelText(/type name/i), { target: { value: 'Novel' } });
    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    expect(onSave.mock.calls[0][0].name).toBe('Novel');
  });

  it('picks a color from the swatch picker and saves it', () => {
    const onSave = vi.fn();
    render(<TypeEditor type={custom()} objectTypes={[]} onSave={onSave} onDelete={() => {}} />);
    const group = screen.getByRole('group', { name: /color/i });
    fireEvent.click(within(group).getByRole('button', { name: 'red' }));
    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    expect(onSave.mock.calls[0][0].color).toBe('red');
  });

  it('clears the color via the no-color swatch', () => {
    const onSave = vi.fn();
    const seeded: ObjectType = { ...custom(), color: 'blue' };
    render(<TypeEditor type={seeded} objectTypes={[]} onSave={onSave} onDelete={() => {}} />);
    const group = screen.getByRole('group', { name: /color/i });
    fireEvent.click(within(group).getByRole('button', { name: /no color/i }));
    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    expect(onSave.mock.calls[0][0].color).toBeNull();
  });

  it('picks an icon from the icon picker, keeping a custom emoji selectable', () => {
    const onSave = vi.fn();
    render(<TypeEditor type={custom()} objectTypes={[]} onSave={onSave} onDelete={() => {}} />);
    const group = screen.getByRole('group', { name: /icon/i });
    expect(within(group).getByRole('button', { name: '📕' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(group).getByRole('button', { name: 'book' }));
    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    expect(onSave.mock.calls[0][0].icon).toBe('book');
  });

  it('is read-only for a builtin type (no save button)', () => {
    render(<TypeEditor type={builtin()} objectTypes={[]} onSave={() => {}} onDelete={() => {}} />);
    expect(screen.queryByRole('button', { name: /save/i })).toBeNull();
    expect(screen.getByText(/built-in/i)).toBeInTheDocument();
  });
});
