import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { Collapse, COLLAPSE_MS } from './Collapse';

const box = (text: string) => screen.getByText(text).closest('.an-collapse');

describe('Collapse', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('content open at mount appears without the enter animation', () => {
    render(<Collapse open><span>Kid</span></Collapse>);
    expect(box('Kid')).toHaveClass('an-collapse--open');
    expect(box('Kid')).not.toHaveClass('an-collapse--enter');
  });

  it('renders nothing while closed', () => {
    render(<Collapse open={false}><span>Kid</span></Collapse>);
    expect(screen.queryByText('Kid')).toBeNull();
  });

  it('opening later mounts the content with the enter animation', () => {
    const { rerender } = render(<Collapse open={false}><span>Kid</span></Collapse>);
    rerender(<Collapse open><span>Kid</span></Collapse>);
    expect(box('Kid')).toHaveClass('an-collapse--open');
    expect(box('Kid')).toHaveClass('an-collapse--enter');
  });

  it('closing keeps the content, inert, until the collapse ends', () => {
    vi.useFakeTimers();
    const { rerender } = render(<Collapse open><span>Kid</span></Collapse>);
    rerender(<Collapse open={false}><span>Kid</span></Collapse>);
    expect(box('Kid')).not.toHaveClass('an-collapse--open');
    expect(box('Kid')).toHaveAttribute('inert');
    act(() => { vi.advanceTimersByTime(COLLAPSE_MS); });
    expect(screen.queryByText('Kid')).toBeNull();
  });

  it('reopening mid-collapse keeps the content mounted', () => {
    vi.useFakeTimers();
    const { rerender } = render(<Collapse open><span>Kid</span></Collapse>);
    rerender(<Collapse open={false}><span>Kid</span></Collapse>);
    act(() => { vi.advanceTimersByTime(COLLAPSE_MS / 2); });
    rerender(<Collapse open><span>Kid</span></Collapse>);
    act(() => { vi.advanceTimersByTime(COLLAPSE_MS); });
    expect(box('Kid')).toHaveClass('an-collapse--open');
    expect(box('Kid')).not.toHaveAttribute('inert');
  });
});
