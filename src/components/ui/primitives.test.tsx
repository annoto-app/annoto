import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { useState } from 'react';
import { Tabs } from './Tabs';
import { Kbd } from './Kbd';
import { Segmented } from './Segmented';

const TABS = [{ id: 'a', label: 'Content' }, { id: 'b', label: 'Properties' }, { id: 'c', label: 'Backlinks' }];

describe('Tabs keyboard', () => {
  it('keeps only the selected tab in the Tab order', () => {
    render(<Tabs tabs={TABS} value="b" />);
    expect(screen.getAllByRole('tab').map((t) => t.tabIndex)).toEqual([-1, 0, -1]);
  });

  it('moves the selection with the arrow keys, wrapping, and focuses the new tab', () => {
    const onChange = vi.fn();
    function Harness() {
      const [v, setV] = useState('a');
      return <Tabs tabs={TABS} value={v} onChange={(id) => { onChange(id); setV(id); }} />;
    }
    render(<Harness />);
    const list = screen.getByRole('tablist');
    fireEvent.keyDown(list, { key: 'ArrowLeft' });
    expect(onChange).toHaveBeenLastCalledWith('c');
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Backlinks' }));
    fireEvent.keyDown(list, { key: 'ArrowRight' });
    expect(onChange).toHaveBeenLastCalledWith('a');
    fireEvent.keyDown(list, { key: 'End' });
    expect(onChange).toHaveBeenLastCalledWith('c');
    fireEvent.keyDown(list, { key: 'Home' });
    expect(onChange).toHaveBeenLastCalledWith('a');
  });

  it('leaves other keys alone', () => {
    const onChange = vi.fn();
    render(<Tabs tabs={TABS} value="a" onChange={onChange} />);
    fireEvent.keyDown(screen.getByRole('tablist'), { key: 'Enter' });
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('Kbd', () => {
  it('renders a kbd chip, small when asked', () => {
    render(<><Kbd>⌘K</Kbd><Kbd size="sm">esc</Kbd></>);
    expect(screen.getByText('⌘K').tagName).toBe('KBD');
    expect(screen.getByText('⌘K')).toHaveClass('an-kbd');
    expect(screen.getByText('esc')).toHaveClass('an-kbd', 'an-kbd--sm');
  });
});

describe('Segmented', () => {
  it('is a radio group that reports the chosen value', () => {
    const onChange = vi.fn();
    render(<Segmented name="theme" aria-label="Theme" value="light" options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} onChange={onChange} />);
    expect(screen.getByRole('radiogroup', { name: 'Theme' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Light' })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: 'Dark' }));
    expect(onChange).toHaveBeenCalledWith('dark');
  });
});
