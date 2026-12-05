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
