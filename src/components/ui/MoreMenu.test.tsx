import { createRef } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { stubPhone } from '../../hooks/testPhone';
import { MoreMenu, type MoreMenuHandle, type MoreMenuItem } from './MoreMenu';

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

  it('Tab closes the menu back onto its trigger, so focus goes on from where it opened', () => {
    render(<MoreMenu items={items()} />);
    fireEvent.click(trigger());
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Tab' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(trigger()).toHaveFocus();
  });

  it('a scroll outside the open menu closes it rather than leave it adrift', () => {
    render(<div data-testid="list"><MoreMenu items={items()} /></div>);
    fireEvent.click(trigger());
    fireEvent.scroll(screen.getByTestId('list'));
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('on a phone it lies at the bottom of the screen, and a page that scrolls under it leaves it open', () => {
    stubPhone(true);
    render(<div data-testid="list"><MoreMenu items={items()} /></div>);
    fireEvent.click(trigger());
    fireEvent.scroll(screen.getByTestId('list'));
    fireEvent(window, new Event('resize')); // the keyboard
    expect(screen.getByRole('menu')).toBeInTheDocument();
  });

  it('marks itself open while its menu shows (a sidebar row keeps its button visible)', () => {
    const { container } = render(<MoreMenu items={items()} size="sm" />);
    const root = container.querySelector('.an-more')!;
    expect(root).not.toHaveAttribute('data-open');
    fireEvent.click(trigger());
    expect(root).toHaveAttribute('data-open');
    expect(trigger()).toHaveClass('an-iconbtn--sm');
  });

  it('opens above its trigger when the window has no room below', () => {
    const rect = (top: number, height: number, right: number, width: number) =>
      ({ top, bottom: top + height, height, left: right - width, right, width, x: right - width, y: top, toJSON: () => ({}) }) as DOMRect;
    const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('an-more__pop') ? rect(0, 120, 200, 200) : rect(window.innerHeight - 40, 28, 300, 28);
    });
    render(<MoreMenu items={items()} />);
    fireEvent.click(trigger());
    // Right edges lined up (300 - 200), bottom 6px above the trigger.
    expect(screen.getByRole('menu').style.translate).toBe(`100px ${window.innerHeight - 40 - 6 - 120}px`);
    spy.mockRestore();
  });

  it('opens where the pointer is (a right-click), its corner at the point, kept inside the window', () => {
    const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return { top: 0, bottom: 120, height: 120, left: 0, right: 200, width: 200, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
    });
    const menu = createRef<MoreMenuHandle>();
    render(<MoreMenu ref={menu} items={items()} />);
    act(() => menu.current?.open({ x: 40, y: 50 }));
    expect(screen.getByRole('menu').style.translate).toBe('40px 50px');
    expect(screen.getByRole('menu')).toHaveAttribute('data-anchor', 'point');
    expect(item('Add to favorites')).toHaveFocus();
    // Too near the right edge: the menu moves left to stay whole.
    act(() => menu.current?.open({ x: window.innerWidth - 10, y: 50 }));
    expect(screen.getByRole('menu').style.translate).toBe(`${window.innerWidth - 8 - 200}px 50px`);
    spy.mockRestore();
  });

  it('open() with no point opens under the button, as a click does', () => {
    const menu = createRef<MoreMenuHandle>();
    render(<MoreMenu ref={menu} items={items()} />);
    act(() => menu.current?.open());
    expect(screen.getByRole('menu')).not.toHaveAttribute('data-anchor');
    expect(trigger()).toHaveAttribute('aria-expanded', 'true');
  });

  it('typing the first letters jumps to the action, and a space in the middle does not pick it', () => {
    const onSelect = vi.fn();
    render(<MoreMenu items={items(onSelect)} />);
    fireEvent.click(trigger());
    const menu = screen.getByRole('menu');
    fireEvent.keyDown(menu, { key: 'd' });
    expect(item('Delete')).toHaveFocus();
    fireEvent.keyDown(menu, { key: 'x', timeStamp: 0 });
    expect(item('Delete')).toHaveFocus();
  });

  it('lights one row: the one under the pointer, or none once it leaves', () => {
    render(<MoreMenu items={items()} />);
    fireEvent.click(trigger());
    fireEvent.pointerMove(item('Copy link'));
    expect(item('Copy link')).toHaveFocus();
    fireEvent.pointerLeave(screen.getByRole('menu'));
    expect(screen.getByRole('menu')).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'ArrowUp' });
    expect(item('Delete')).toHaveFocus();
  });

  it('pressed, slid onto an action and released, it picks it in one gesture', () => {
    const onSelect = vi.fn();
    render(<MoreMenu items={items(onSelect)} />);
    fireEvent.pointerDown(trigger(), { button: 0, pointerType: 'mouse', clientX: 0, clientY: 0 });
    fireEvent.pointerUp(item('Copy link'), { clientX: 0, clientY: 60 });
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('a plain click still opens it and leaves it open, with no row lit', () => {
    render(<MoreMenu items={items()} />);
    fireEvent.pointerDown(trigger(), { button: 0, pointerType: 'mouse', clientX: 5, clientY: 5 });
    fireEvent.pointerUp(trigger(), { clientX: 5, clientY: 5 });
    fireEvent.click(trigger(), { detail: 1 });
    expect(screen.getByRole('menu')).toHaveFocus();
    fireEvent.pointerDown(trigger(), { button: 0, pointerType: 'mouse' });
    fireEvent.click(trigger(), { detail: 1 });
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
