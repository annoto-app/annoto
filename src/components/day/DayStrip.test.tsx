import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { DayStrip } from './DayStrip';

describe('DayStrip', () => {
  it('calls onSelectDay with the previous day ISO when ◀ is clicked', () => {
    const onSelectDay = vi.fn();
    render(<DayStrip date="2026-06-06" onSelectDay={onSelectDay} />);
    fireEvent.click(screen.getByRole('button', { name: 'Previous day' }));
    expect(onSelectDay).toHaveBeenCalledWith('2026-06-05');
  });

  it('calls onSelectDay with the next day ISO when ▶ is clicked', () => {
    const onSelectDay = vi.fn();
    render(<DayStrip date="2026-06-06" onSelectDay={onSelectDay} />);
    fireEvent.click(screen.getByRole('button', { name: 'Next day' }));
    expect(onSelectDay).toHaveBeenCalledWith('2026-06-07');
  });

  it('marks the focused day as current and navigates to a strip day', () => {
    const onSelectDay = vi.fn();
    render(<DayStrip date="2026-06-06" onSelectDay={onSelectDay} />);
    const current = document.querySelector('.app-day.today');
    expect(current?.querySelector('.app-day__n')?.textContent).toBe('6');
    // Click the day two ahead (the 8th).
    fireEvent.click(screen.getByText('8'));
    expect(onSelectDay).toHaveBeenCalledWith('2026-06-08');
  });
});
