import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { ObjectType } from '../../types/domain';
import { TypePicker } from './TypePicker';

function type(id: string, name: string): ObjectType {
  return { id, name, icon: '📄', color: null, isBuiltin: false, properties: [], createdAt: 'x', updatedAt: 'x' };
}

describe('TypePicker', () => {
  it('lists types and fires onPick on click', () => {
    const onPick = vi.fn();
    render(<TypePicker types={[type('t1', 'Page'), type('t2', 'Book')]} onPick={onPick} onClose={() => {}} />);
    fireEvent.click(screen.getByRole('menuitem', { name: /Book/ }));
    expect(onPick).toHaveBeenCalledWith('t2');
  });

  it('closes on Escape', () => {
    const onClose = vi.fn();
    render(<TypePicker types={[type('t1', 'Page')]} onPick={() => {}} onClose={onClose} />);
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });
});
