import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Segmented } from './Segmented';
import { Tabs } from './Tabs';
import { midway } from './useSlidingMark';

const OPTIONS = [{ value: 'a', label: 'One' }, { value: 'b', label: 'Two' }, { value: 'c', label: 'Three' }] as const;
const TABS = [{ id: 'a', label: 'One' }, { id: 'b', label: 'Two' }];
const animate = vi.fn((_f: Keyframe[], _t: KeyframeAnimationOptions) => ({ playState: 'finished' }) as Animation);

beforeEach(() => {
  animate.mockClear();
  document.documentElement.style.setProperty('--motion-move', '200ms cubic-bezier(0.45, 0, 0.25, 1)');
  Element.prototype.animate = animate as unknown as Element['animate'];
  // A row of 100px pieces, in order.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return new DOMRect([...(this.parentElement?.children ?? [])].indexOf(this) * 100, 0, 100, 26);
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  delete (Element.prototype as { animate?: unknown }).animate;
  document.documentElement.removeAttribute('style');
});

describe('the mark of the chosen one', () => {
  it('is just there at first', () => {
    render(<Segmented name="n" value="a" options={OPTIONS} onChange={() => {}} />);
    expect(animate).not.toHaveBeenCalled();
  });

  it('slides from the last choice to the new one', () => {
    const { rerender } = render(<Segmented name="n" value="a" options={OPTIONS} onChange={() => {}} />);
    rerender(<Segmented name="n" value="c" options={OPTIONS} onChange={() => {}} />);
    expect(animate).toHaveBeenCalledOnce();
    expect(animate.mock.calls[0][0][0].transform).toBe('translate(-200px, 0px) scale(1, 1)');
    expect(animate.mock.calls[0][1]).toMatchObject({ pseudoElement: '::before' });
    expect(animate.mock.contexts[0]).toBe(screen.getByText('Three').closest('label'));
  });

  it('is a line under a tab', () => {
    const { rerender } = render(<Tabs tabs={TABS} value="b" />);
    rerender(<Tabs tabs={TABS} value="a" />);
    expect(animate.mock.calls[0][1]).toMatchObject({ pseudoElement: '::after' });
  });

  it('comes from nowhere when the last choice is gone', () => {
    const { rerender } = render(<Tabs tabs={TABS} value="b" />);
    rerender(<Tabs tabs={TABS.slice(0, 1)} value="a" />);
    expect(animate).not.toHaveBeenCalled();
  });

  it('a choice made on the way starts from where the mark is', () => {
    const at = (left: number, width: number) => ({ left, top: 0, width, height: 26 });
    expect(midway(at(0, 100), at(200, 50), 0.5)).toEqual(at(100, 75));
  });
});
