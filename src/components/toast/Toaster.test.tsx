import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Toaster } from './Toaster';
import { MAX_TOASTS, TOAST_MS, dismissToast, runToastAction, showToast, useToasts } from './toastStore';

describe('Toaster', () => {
  beforeEach(() => { vi.useFakeTimers(); useToasts.setState({ toasts: [] }); });
  afterEach(() => vi.useRealTimers());

  it('announces toasts through one polite live region that is always there', () => {
    render(<Toaster />);
    const region = screen.getByLabelText('Notifications');
    expect(region).toHaveAttribute('aria-live', 'polite');
    act(() => { showToast({ text: 'Archived', tone: 'done' }); });
    expect(region).toHaveTextContent('Archived');
  });

  it('goes after its time, and stays while pointed at or focused', () => {
    render(<Toaster />);
    act(() => { showToast({ text: 'Moved to Fri, Dec 11' }); });
    const toast = screen.getByText('Moved to Fri, Dec 11').closest('.an-toast')!;
    fireEvent.mouseEnter(toast);
    act(() => vi.advanceTimersByTime(TOAST_MS * 2));
    expect(screen.getByText('Moved to Fri, Dec 11')).toBeInTheDocument();
    fireEvent.mouseLeave(toast);
    act(() => vi.advanceTimersByTime(TOAST_MS));
    expect(screen.queryByText('Moved to Fri, Dec 11')).toBeNull();
  });

  it('runs its action once, then goes', () => {
    const run = vi.fn();
    render(<Toaster />);
    act(() => { showToast({ text: 'Archived', action: { label: 'Undo', hint: '⌘Z', run } }); });
    fireEvent.click(screen.getByRole('button', { name: /Undo/ }));
    expect(run).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Archived')).toBeNull();
  });

  it('keeps an error, as an alert, until dismissed', () => {
    render(<Toaster />);
    act(() => { showToast({ text: "Couldn't export: disk full", tone: 'error', duration: null }); });
    act(() => vi.advanceTimersByTime(TOAST_MS * 3));
    expect(screen.getByRole('alert')).toHaveTextContent('disk full');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('stacks toasts, newest last, and drops the oldest past the limit', () => {
    render(<Toaster />);
    act(() => { for (let i = 1; i <= MAX_TOASTS + 1; i++) showToast({ text: `Toast ${i}` }); });
    const texts = Array.from(document.querySelectorAll('.an-toast__text')).map((n) => n.textContent);
    expect(texts).toEqual(Array.from({ length: MAX_TOASTS }, (_, i) => `Toast ${i + 2}`));
  });
});

describe('a toast that changes', () => {
  beforeEach(() => { vi.useFakeTimers(); useToasts.setState({ toasts: [] }); });
  afterEach(() => vi.useRealTimers());

  it('keeps its pill when the next one has the same key: only the words are new, and its time starts again', () => {
    render(<Toaster />);
    act(() => { showToast({ key: 'inbox', text: 'Archived' }); });
    const pill = screen.getByText('Archived').closest('.an-toast');
    expect(screen.getByText('Archived')).not.toHaveAttribute('data-changed');
    act(() => vi.advanceTimersByTime(TOAST_MS - 1000));
    act(() => { showToast({ key: 'inbox', text: 'Filed as Book' }); });
    expect(screen.getByText('Filed as Book').closest('.an-toast')).toBe(pill);
    expect(screen.getByText('Filed as Book')).toHaveAttribute('data-changed');
    act(() => vi.advanceTimersByTime(TOAST_MS - 1));
    expect(screen.getByText('Filed as Book')).toBeInTheDocument();
  });

  it('is a new element when it turns into an error, so it is read out at once', () => {
    render(<Toaster />);
    act(() => { showToast({ key: 'export', text: 'Exporting…' }); });
    const pill = screen.getByText('Exporting…').closest('.an-toast');
    act(() => { showToast({ key: 'export', text: "Couldn't export", tone: 'error' }); });
    expect(screen.getByRole('alert')).not.toBe(pill);
  });
});

describe('swiping a toast', () => {
  beforeEach(() => useToasts.setState({ toasts: [] }));
  const swipe = (el: Element, x: number, ms: number) => {
    const at = (type: string, clientX: number, timeStamp: number) => {
      const e = new MouseEvent(type, { bubbles: true, clientX, button: 0 });
      Object.defineProperties(e, { pointerId: { value: 1 }, timeStamp: { value: timeStamp } });
      fireEvent(el, e);
    };
    at('pointerdown', 100, 1); at('pointermove', 100 + x, ms); at('pointerup', 100 + x, ms);
  };
  const toast = () => screen.getByText('Archived').closest<HTMLElement>('.an-toast')!;

  it.each([['a flick', 20, 50], ['a long pull', -90, 2000]])('%s sends it away', (_, x, ms) => {
    render(<Toaster />);
    act(() => { showToast({ text: 'Archived' }); });
    swipe(toast(), x, ms);
    expect(screen.queryByText('Archived')).toBeNull();
  });

  it('a short slow pull lets it settle back', () => {
    render(<Toaster />);
    act(() => { showToast({ text: 'Archived' }); });
    swipe(toast(), 30, 1000);
    expect(toast().style.translate).toBe('');
  });

  it('a press on its button is the button\'s', () => {
    render(<Toaster />);
    act(() => { showToast({ text: 'Archived', action: { label: 'Undo', run: vi.fn() } }); });
    swipe(screen.getByRole('button', { name: 'Undo' }), 200, 50);
    expect(screen.getByText('Archived')).toBeInTheDocument();
  });
});

describe('toastStore', () => {
  beforeEach(() => useToasts.setState({ toasts: [] }));

  it('replaces a toast with the same key, telling the old one it closed', () => {
    const onClose = vi.fn();
    showToast({ key: 'inbox', text: 'Archived', onClose });
    showToast({ key: 'inbox', text: 'Filed as Book' });
    expect(useToasts.getState().toasts.map((t) => t.text)).toEqual(['Filed as Book']);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('runToastAction runs a live toast once and says whether it did', () => {
    const run = vi.fn();
    const id = showToast({ text: 'Archived', action: { label: 'Undo', run } });
    expect(runToastAction(id)).toBe(true);
    expect(runToastAction(id)).toBe(false);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('dismissToast tells onClose once', () => {
    const onClose = vi.fn();
    const id = showToast({ text: 'Done', onClose });
    dismissToast(id);
    dismissToast(id);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
