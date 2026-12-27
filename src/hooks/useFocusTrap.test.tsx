import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useRef } from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { useFocusTrap } from './useFocusTrap';

function Dialog({ onEscape, active = true, restoreFocus }: { onEscape?: () => void; active?: boolean; restoreFocus?: () => boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, { onEscape, active, restoreFocus });
  return (
    <div ref={ref} role="dialog" aria-label="Test">
      <button>first</button>
      <button>middle</button>
      <button>last</button>
    </div>
  );
}

describe('useFocusTrap', () => {
  beforeEach(() => cleanup());

  it('focuses the first focusable element on activation', () => {
    render(<Dialog />);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'first' }));
  });

  it('cycles to the first element when Tab is pressed on the last', () => {
    render(<Dialog />);
    const dialog = screen.getByRole('dialog');
    const first = screen.getByRole('button', { name: 'first' });
    const last = screen.getByRole('button', { name: 'last' });
    last.focus();
    fireEvent.keyDown(dialog, { key: 'Tab' });
    expect(document.activeElement).toBe(first);
  });

  it('cycles to the last element when Shift+Tab is pressed on the first', () => {
    render(<Dialog />);
    const dialog = screen.getByRole('dialog');
    const first = screen.getByRole('button', { name: 'first' });
    const last = screen.getByRole('button', { name: 'last' });
    first.focus();
    fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it('routes Escape to onEscape', () => {
    let escaped = false;
    render(<Dialog onEscape={() => { escaped = true; }} />);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(escaped).toBe(true);
  });

  it('keeps focus inside when the focused control goes, so Escape still works', async () => {
    let escaped = false;
    render(<Dialog onEscape={() => { escaped = true; }} />);
    screen.getByRole('button', { name: 'first' }).remove();
    await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByRole('dialog')));
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(escaped).toBe(true);
  });

  it('restores focus to the previously focused element on unmount', () => {
    const outside = document.createElement('button');
    outside.textContent = 'outside';
    document.body.appendChild(outside);
    outside.focus();
    expect(document.activeElement).toBe(outside);

    const { unmount } = render(<Dialog />);
    expect(document.activeElement).not.toBe(outside);
    unmount();
    expect(document.activeElement).toBe(outside);
    outside.remove();
  });

  it('leaves focus alone on teardown when restoreFocus says no (the dialog moved the person elsewhere)', () => {
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    outside.focus();
    const { unmount } = render(<Dialog restoreFocus={() => false} />);
    unmount();
    expect(document.activeElement).not.toBe(outside);
    outside.remove();
  });

  it('does nothing when inactive', () => {
    const outside = document.createElement('button');
    document.body.appendChild(outside);
    outside.focus();
    render(<Dialog active={false} />);
    expect(document.activeElement).toBe(outside);
    outside.remove();
  });

  it('skips a control marked data-no-autofocus when it opens, and a control out of the Tab order when it wraps', () => {
    function Palette() {
      const ref = useRef<HTMLDivElement>(null);
      useFocusTrap(ref);
      return (
        <div ref={ref} role="dialog" aria-label="Palette">
          <button data-no-autofocus="">close</button>
          <input aria-label="query" />
          <button tabIndex={-1}>row</button>
        </div>
      );
    }
    render(<Palette />);
    const query = screen.getByRole('textbox', { name: 'query' });
    const close = screen.getByRole('button', { name: 'close' });
    expect(query).toHaveFocus();
    // The row is reached with the arrows, not Tab: from the field (the last Tab stop) Tab wraps to Close.
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Tab' });
    expect(close).toHaveFocus();
  });
});
