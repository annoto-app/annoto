import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ListMotion } from './ListMotion';
import { Rolling } from './Rolling';

const animate = vi.fn(() => ({}) as Animation);

beforeEach(() => {
  animate.mockClear();
  for (const m of ['enter', 'exit', 'move']) document.documentElement.style.setProperty(`--motion-${m}`, '200ms linear');
  Element.prototype.animate = animate as unknown as Element['animate'];
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return new DOMRect(0, [...document.querySelectorAll('li')].indexOf(this as HTMLLIElement) * 40, 200, 40);
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  delete (Element.prototype as { animate?: unknown }).animate;
  document.documentElement.removeAttribute('style');
});

function List({ rows, order }: { rows: string[]; order: string }) {
  return (
    <div data-move-root="">
      <ListMotion order={order} />
      <ul>{rows.map((r) => <li key={r} data-move={r}>{r}</li>)}</ul>
    </div>
  );
}

describe('ListMotion', () => {
  it('slides the rows when their order changes', () => {
    const { rerender } = render(<List rows={['a', 'b']} order="ab" />);
    expect(animate).not.toHaveBeenCalled();
    rerender(<List rows={['b', 'a']} order="ba" />);
    expect(animate.mock.contexts).toEqual(expect.arrayContaining([screen.getByText('a'), screen.getByText('b')]));
  });

  it('leaves alone a change that is not in `order`: a list filtered as one types', () => {
    const { rerender } = render(<List rows={['a', 'b', 'c']} order="by title" />);
    rerender(<List rows={['c']} order="by title" />);
    expect(animate).not.toHaveBeenCalled();
  });
});

describe('Rolling', () => {
  it('is just there at first, then more comes from below and less from above', () => {
    const { rerender } = render(<Rolling value={3} />);
    expect(screen.getByText('3')).not.toHaveAttribute('data-from');
    rerender(<Rolling value={4} />);
    expect(screen.getByText('4')).toHaveAttribute('data-from', 'below');
    rerender(<Rolling value={2} />);
    expect(screen.getByText('2')).toHaveAttribute('data-from', 'above');
  });
});
