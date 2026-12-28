import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { stubPhone } from '../../hooks/testPhone';
import { Popover, placeAt } from './Popover';

describe('placeAt', () => {
  const win = { width: 760, height: 620 };
  const panel = { width: 264, height: 300 };
  const at = (left: number, top: number) => ({ left, right: left + 100, top, bottom: top + 24 });

  it('goes under its control, one of their edges lined up', () => {
    expect(placeAt(at(200, 100), panel, win, 'start')).toEqual({ left: 200, top: 130, side: 'bottom' });
    expect(placeAt(at(400, 100), panel, win, 'end')).toEqual({ left: 236, top: 130, side: 'bottom' });
  });
  it('goes over it when only that fits', () => {
    expect(placeAt(at(200, 500), panel, win, 'start')).toEqual({ left: 200, top: 194, side: 'top' });
  });
  it('stays inside the window when neither does, and sideways', () => {
    expect(placeAt(at(600, 290), panel, win, 'start')).toEqual({ left: 488, top: 312, side: 'bottom' });
    expect(placeAt(at(0, 100), panel, win, 'end').left).toBe(8);
  });
});

describe('Popover', () => {
  it('closes on Esc, giving the focus back, and on a press elsewhere; its own control is not elsewhere', () => {
    const onClose = vi.fn();
    render(<><span><button>Due</button><Popover label="Due" onClose={onClose}><input aria-label="Day" /></Popover></span><button>Elsewhere</button></>);
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Due' }));
    fireEvent.mouseDown(screen.getByRole('textbox'));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' });
    expect(onClose).toHaveBeenLastCalledWith(true);
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Elsewhere' }));
    expect(onClose).toHaveBeenLastCalledWith(false);
    onClose.mockClear();
    fireEvent.scroll(screen.getByRole('textbox')); // its own list
    fireEvent.scroll(screen.getByRole('button', { name: 'Elsewhere' })); // moves nothing under it: WebKit scrolls a field's text back as it is left
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.scroll(document);
    expect(onClose).toHaveBeenCalledWith(false);
  });

  it('on a phone it lies at the bottom of the screen: it takes the focus, and a scroll or the keyboard leaves it open', () => {
    stubPhone(true);
    const onClose = vi.fn();
    render(<span><button>Due</button><Popover label="Due" onClose={onClose}><button>Today</button></Popover></span>);
    expect(screen.getByRole('dialog', { name: 'Due' })).toHaveFocus();
    fireEvent.scroll(document);
    fireEvent(window, new Event('resize'));
    expect(onClose).not.toHaveBeenCalled();
  });
});
