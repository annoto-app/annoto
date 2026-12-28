import { act, fireEvent, render, screen } from '@testing-library/react';
import { useEffect, useState, type ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeSheet, dragSheets, topSheet } from './sheets';

const HEIGHT_PX = 400;

/** A menu as the app draws them: it closes on Esc. */
function Menu(): ReactElement | null {
  const [open, setOpen] = useState(true);
  useEffect(() => dragSheets(), []);
  if (!open) return null;
  return (
    <div className="an-pop" data-testid="sheet" onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); }}>
      <input aria-label="Find" />
      <div data-testid="list"><button type="button">First</button></div>
    </div>
  );
}

const finger = (y: number, x = 100) => ({ touches: [{ clientX: x, clientY: y }] });
/** Slowly: how far it went is what counts, not how fast. */
function pull(on: Element, to: { y: number; x?: number }) {
  fireEvent.touchStart(on, finger(100));
  fireEvent.touchMove(on, finger(110, to.x === undefined ? 100 : 100 + to.x / 10));
  fireEvent.touchMove(on, finger(to.y, 100 + (to.x ?? 0)));
  const end = new Event('touchend', { bubbles: true });
  Object.defineProperty(end, 'timeStamp', { value: Date.now() + 1000 });
  fireEvent(on, end);
}

let height: PropertyDescriptor | undefined;
beforeEach(() => {
  height = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => HEIGHT_PX });
  render(<Menu />);
});
afterEach(() => { if (height) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', height); });

const isOpen = () => screen.queryByTestId('sheet') !== null;

describe('a sheet under a finger', () => {
  it('leaves when it is pulled well down', () => {
    pull(screen.getByText('First'), { y: 100 + HEIGHT_PX / 2 });
    expect(isOpen()).toBe(false);
  });

  it('comes back from a short pull', () => {
    pull(screen.getByText('First'), { y: 140 });
    expect(isOpen()).toBe(true);
    expect(screen.getByTestId('sheet').style.transform).toBe('');
  });

  it('stays for a finger that goes across, or scrolls a list back to its start, or moves the caret', () => {
    pull(screen.getByText('First'), { y: 112, x: 300 });
    expect(isOpen()).toBe(true);
    screen.getByTestId('list').scrollTop = 30;
    pull(screen.getByText('First'), { y: 400 });
    expect(isOpen()).toBe(true);
    pull(screen.getByLabelText('Find'), { y: 400 });
    expect(isOpen()).toBe(true);
  });

  it('is the one a tap beside it closes', () => {
    act(() => closeSheet(topSheet()!));
    expect(topSheet()).toBeNull();
  });
});
