import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { Tooltips, TOOLTIP_DELAY_MS } from './Tooltip';
import { IconButton } from './IconButton';

function setup() {
  render(
    <>
      <Tooltips />
      <IconButton label="More" shortcut="⌘L">…</IconButton>
      <IconButton label="Star">*</IconButton>
    </>,
  );
  return { more: screen.getByRole('button', { name: 'More' }), star: screen.getByRole('button', { name: 'Star' }) };
}
const tip = () => document.querySelector('.an-tooltip');
const hover = (el: Element) => fireEvent.pointerOver(el, { pointerType: 'mouse' });
const leave = (el: Element) => fireEvent.pointerOut(el, { pointerType: 'mouse' });

describe('Tooltips', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('an icon button carries its label for the tooltip instead of a native title', () => {
    const { more } = setup();
    expect(more).not.toHaveAttribute('title');
    expect(more).toHaveAttribute('data-tooltip', 'More');
    expect(more).toHaveAttribute('data-tooltip-kbd', '⌘L');
  });

  it('shows the label and shortcut after the hover delay, and hides on leave', () => {
    const { more } = setup();
    hover(more);
    act(() => { vi.advanceTimersByTime(TOOLTIP_DELAY_MS - 1); });
    expect(tip()).toBeNull();
    act(() => { vi.advanceTimersByTime(1); });
    expect(tip()).toHaveTextContent('More⌘L');
    expect(tip()).toHaveAttribute('aria-hidden', 'true');
    leave(more);
    expect(tip()).toBeNull();
  });

  it('opens the next tooltip at once while the previous one just closed', () => {
    const { more, star } = setup();
    hover(more);
    act(() => { vi.advanceTimersByTime(TOOLTIP_DELAY_MS); });
    leave(more);
    hover(star);
    expect(tip()).toHaveTextContent('Star');
  });

  it('shows at once on keyboard focus and hides on Escape', () => {
    const { star } = setup();
    act(() => { star.focus(); });
    expect(tip()).toHaveTextContent('Star');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(tip()).toBeNull();
  });

  it('goes with its button when that is taken away and the focus moves on', () => {
    const { more } = setup();
    const next = document.body.appendChild(document.createElement('button'));
    fireEvent.focusIn(more);
    expect(tip()).not.toBeNull();
    vi.spyOn(more, 'isConnected', 'get').mockReturnValue(false); // React's node: taken out only as far as the tooltip sees
    act(() => next.focus());
    expect(tip()).toBeNull();
    next.remove();
  });

  it('stays hidden while a button is held: a drag that takes the pointer is told it is over its handle again', () => {
    const { more } = setup();
    hover(more);
    act(() => { vi.advanceTimersByTime(TOOLTIP_DELAY_MS); });
    fireEvent.pointerDown(more, { pointerType: 'mouse', buttons: 1 });
    fireEvent.pointerOver(more, { pointerType: 'mouse', buttons: 1 });
    act(() => { vi.advanceTimersByTime(TOOLTIP_DELAY_MS); });
    expect(tip()).toBeNull();
  });

  it('stays hidden when focus follows a click, and on touch', () => {
    const { star, more } = setup();
    fireEvent.pointerDown(star, { pointerType: 'mouse' });
    act(() => { star.focus(); });
    expect(tip()).toBeNull();
    fireEvent.pointerOver(more, { pointerType: 'touch' });
    act(() => { vi.advanceTimersByTime(TOOLTIP_DELAY_MS); });
    expect(tip()).toBeNull();
  });

  it('a press hides a pending or open tooltip', () => {
    const { more } = setup();
    hover(more);
    fireEvent.pointerDown(more, { pointerType: 'mouse' });
    act(() => { vi.advanceTimersByTime(TOOLTIP_DELAY_MS); });
    expect(tip()).toBeNull();
  });
});

describe('Tooltips placement', () => {
  const rect = (top: number, height: number) => ({ top, bottom: top + height, left: 100, right: 132, width: 32, height, x: 100, y: top, toJSON: () => ({}) }) as DOMRect;

  it('goes below by default and above when the element asks for it', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('an-tooltip') ? rect(0, 24) : rect(300, 32);
    });
    render(
      <>
        <Tooltips />
        <button type="button" data-tooltip="Below">b</button>
        <button type="button" data-tooltip="Above" data-tooltip-side="top">a</button>
      </>,
    );
    act(() => { screen.getByText('b').focus(); });
    expect(tip()).toHaveAttribute('data-side', 'bottom');
    expect((tip() as HTMLElement).style.top).toBe('338px');
    act(() => { screen.getByText('a').focus(); });
    expect(tip()).toHaveAttribute('data-side', 'top');
    expect((tip() as HTMLElement).style.top).toBe('270px');
    vi.restoreAllMocks();
  });
});
