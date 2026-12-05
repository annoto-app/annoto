import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { DocDateMenu } from './DocDateMenu';
import { shortDate } from '../../lib/date/day';

describe('DocDateMenu', () => {
  it('shortDate reads the ISO as a local day — no off-by-one from UTC parsing', () => {
    expect(shortDate('2026-06-12')).toContain('12');
    expect(shortDate('not-a-date')).toBe('not-a-date');
  });

  it('shows the label with the resolved day and picks on mousedown', () => {
    const onPick = vi.fn();
    const item = { date: '2026-06-12', label: 'Tomorrow' };
    render(<DocDateMenu results={[item]} onPick={onPick} />);
    const row = screen.getByRole('option', { name: /Tomorrow/ });
    expect(row.textContent).toContain(shortDate('2026-06-12'));
    fireEvent.mouseDown(row);
    expect(onPick).toHaveBeenCalledWith(item);
  });

  it('puts repeat picks under their own heading, Don\'t repeat saying the date it keeps', () => {
    const { container } = render(<DocDateMenu results={[
      { date: '2026-12-05', label: 'Today' },
      { date: '2026-12-10', label: "Don't repeat", stop: true },
      { date: '2026-12-07', label: 'Every Monday', repeat: 'FREQ=WEEKLY;BYDAY=MO' },
    ]} onPick={() => {}} />);
    const rows = [...container.querySelectorAll('li')].map((li) => li.textContent);
    expect(rows[0]).toBe('Set date');
    expect(rows[2]).toBe('Repeat');
    expect(screen.getAllByRole('option')).toHaveLength(3);
    expect(screen.getByRole('option', { name: /Don't repeat/ }).textContent).toContain(`Keeps ${shortDate('2026-12-10')}`);
  });
});
