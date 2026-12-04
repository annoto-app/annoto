import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MoreMenu, type MoreMenuItem } from './MoreMenu';

function items(onSelect = vi.fn()): MoreMenuItem[] {
  return [
    { id: 'star', label: 'Add to favorites', onSelect },
    { id: 'copy', label: 'Copy link', hint: '⌘L', onSelect },
    { id: 'delete', label: 'Delete', danger: true, separated: true, onSelect },
  ];
}

const trigger = () => screen.getByRole('button', { name: 'More' });
const item = (name: string) => screen.getByRole('menuitem', { name: new RegExp(name) });

describe('MoreMenu', () => {
  it('opens on the trigger with the first action focused', () => {
    render(<MoreMenu items={items()} />);
    fireEvent.click(trigger());
    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(trigger()).toHaveAttribute('aria-expanded', 'true');
    expect(item('Add to favorites')).toHaveFocus();
  });

  it('moves through the actions with the arrows, Home and End, wrapping around', () => {
    render(<MoreMenu items={items()} />);
    fireEvent.click(trigger());
    const menu = screen.getByRole('menu');
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(item('Copy link')).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'End' });
    expect(item('Delete')).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(item('Add to favorites')).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    expect(item('Delete')).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'Home' });
    expect(item('Add to favorites')).toHaveFocus();
  });

  it('opens from the keyboard with the down arrow on the trigger', () => {
    render(<MoreMenu items={items()} />);
    fireEvent.keyDown(trigger(), { key: 'ArrowDown' });
    expect(item('Add to favorites')).toHaveFocus();
  });

  it('Escape closes the menu and puts focus back on the trigger', () => {
    render(<MoreMenu items={items()} />);
    fireEvent.click(trigger());
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(trigger()).toHaveFocus();
  });

  it('runs the chosen action once and closes', () => {
    const onSelect = vi.fn();
    render(<MoreMenu items={items(onSelect)} />);
    fireEvent.click(trigger());
    fireEvent.click(item('Copy link'));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('shows the shortcut beside an action and a divider before a separated one', () => {
    render(<MoreMenu items={items()} />);
    fireEvent.click(trigger());
    expect(item('Copy link')).toHaveTextContent('⌘L');
    expect(screen.getAllByRole('separator')).toHaveLength(1);
  });
});
