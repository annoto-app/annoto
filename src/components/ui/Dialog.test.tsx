import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState, type ReactElement } from 'react';
import { Button } from './Button';
import { DIALOG_EXIT_MS, Dialog, useDialog, type DialogProps } from './Dialog';

/** The way the person reached for it last: a click fades a dialog, a key opens and closes it at once. */
const byPointer = () => fireEvent.pointerDown(window);
const byKey = () => fireEvent.keyDown(window, { key: 'Enter' });

function Harness({ onClose, children, ...props }: { onClose: () => void } & Partial<Omit<DialogProps, 'control'>>): ReactElement {
  const dialog = useDialog(onClose);
  return (
    <Dialog
      control={dialog}
      title="Rename"
      footer={<><Button variant="ghost" onClick={dialog.close}>Cancel</Button><Button>Save</Button></>}
      {...props}
    >
      {children ?? <input aria-label="Name" />}
    </Dialog>
  );
}

afterEach(() => vi.useRealTimers());

describe('Dialog', () => {
  it('is a labelled modal that opens on its first control, never on Close', () => {
    render(<Harness onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'Rename' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Close' })).toHaveAttribute('data-tooltip-kbd', 'Esc');
  });

  it('a key closes it at once', () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Name' }), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a click fades it out, lets clicks through while it fades, and closes once', () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    byPointer();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    const scrim = screen.getByRole('dialog').parentElement!;
    expect(scrim).toHaveAttribute('data-closing');
    fireEvent.click(screen.getByRole('button', { name: 'Close' })); // a second ask is ignored
    act(() => { vi.advanceTimersByTime(DIALOG_EXIT_MS - 1); });
    expect(onClose).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(1); });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a click on the scrim closes it; a press that starts inside and ends outside does not', () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    byKey();
    const scrim = screen.getByRole('dialog').parentElement!;
    fireEvent.mouseDown(screen.getByRole('textbox', { name: 'Name' })); // selecting text, dragged out
    fireEvent.click(scrim);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('dialog'));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.mouseDown(scrim);
    fireEvent.click(scrim);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a confirmation has no Close and ignores the scrim, but Esc cancels it', () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} role="alertdialog" size="sm"><p>The notes leave this browser.</p></Harness>);
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus(); // the safe choice comes first
    fireEvent.click(screen.getByRole('alertdialog').parentElement!);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('while something is in flight nothing dismisses it', () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} dismissible={false} />);
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Name' }), { key: 'Escape' });
    fireEvent.click(screen.getByRole('dialog').parentElement!);
    expect(screen.getByRole('button', { name: 'Close' })).toBeDisabled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('opened from the keyboard it appears at once; from a click it enters', () => {
    byKey();
    const { unmount } = render(<Harness onClose={vi.fn()} />);
    expect(screen.getByRole('dialog').parentElement).toHaveAttribute('data-instant');
    unmount();
    byPointer();
    render(<Harness onClose={vi.fn()} />);
    expect(screen.getByRole('dialog').parentElement).not.toHaveAttribute('data-instant');
  });

  it('gives focus back to the control that opened it', () => {
    function Opener(): ReactElement {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>Open</button>
          {open ? <Harness onClose={() => setOpen(false)} /> : null}
        </>
      );
    }
    render(<Opener />);
    const opener = screen.getByRole('button', { name: 'Open' });
    opener.focus();
    fireEvent.click(opener);
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Name' }), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(opener).toHaveFocus();
  });
});
