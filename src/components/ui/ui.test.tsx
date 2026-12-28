import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Button } from './Button';
import { IconButton } from './IconButton';
import { Input } from './Input';
import { Checkbox } from './Checkbox';
import { Switch } from './Switch';
import { Tag } from './Tag';
import { Card } from './Card';
import { SidebarItem } from './SidebarItem';
import { PropertyRow } from './PropertyRow';
import { Tabs } from './Tabs';
import { ObjectChip } from './ObjectChip';
import { splitTitlePrefix } from '../../lib/titlePrefix';
import { Badge } from './Badge';
import { DueBadge } from './DueBadge';

describe('ui components', () => {
  it('Button renders children as a native button and fires onClick', () => {
    const fn = vi.fn();
    render(<Button onClick={fn}>Save</Button>);
    const b = screen.getByRole('button', { name: 'Save' });
    fireEvent.click(b);
    expect(fn).toHaveBeenCalled();
    expect(b).toHaveClass('an-btn');
  });
  it('IconButton exposes its label as the accessible name', () => {
    render(<IconButton label="Remove">✕</IconButton>);
    expect(screen.getByRole('button', { name: 'Remove' })).toBeInTheDocument();
  });
  it('Input forwards aria-label/value/onChange to a textbox', () => {
    const fn = vi.fn();
    render(<Input aria-label="Name" value="x" onChange={fn} />);
    const i = screen.getByLabelText('Name');
    fireEvent.change(i, { target: { value: 'y' } });
    expect(fn).toHaveBeenCalled();
  });
  it('Checkbox is a controlled checkbox', () => {
    const fn = vi.fn();
    render(<Checkbox checked={false} onChange={fn} />);
    fireEvent.click(screen.getByRole('checkbox'));
    expect(fn).toHaveBeenCalled();
  });
  it('Switch renders role=switch', () => {
    render(<Switch checked={false} onChange={() => {}} label="Dark" />);
    expect(screen.getByRole('switch')).toBeInTheDocument();
  });
});

describe('data/nav components', () => {
  it('Tag fires onClick and onRemove (remove labelled "Remove tag")', () => {
    const open = vi.fn(); const rm = vi.fn();
    render(<Tag label="book" onClick={open} onRemove={rm} />);
    fireEvent.click(screen.getByRole('button', { name: '# book' }));
    expect(open).toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText('Remove tag'));
    expect(rm).toHaveBeenCalled();
  });
  it('SidebarItem renders a button with its label + active', () => {
    const fn = vi.fn();
    render(<SidebarItem label="Tasks" active onClick={fn} />);
    const b = screen.getByRole('button', { name: 'Tasks' });
    fireEvent.click(b); expect(fn).toHaveBeenCalled();
    expect(b).toHaveClass('an-side--active');
  });
  it('Card as="button" is a clickable button', () => {
    const fn = vi.fn();
    render(<Card as="button" type="button" interactive onClick={fn}>Alpha</Card>);
    fireEvent.click(screen.getByRole('button', { name: 'Alpha' }));
    expect(fn).toHaveBeenCalled();
  });
  it('PropertyRow renders label + value', () => {
    render(<PropertyRow label="Priority">High</PropertyRow>);
    expect(screen.getByText('Priority')).toBeInTheDocument();
    expect(screen.getByText('High')).toBeInTheDocument();
  });
  it('Tabs renders role=tab and fires onChange', () => {
    const fn = vi.fn();
    render(<Tabs variant="segmented" tabs={[{ id: 'list', label: 'List' }, { id: 'table', label: 'Table' }]} value="list" onChange={fn} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Table' }));
    expect(fn).toHaveBeenCalledWith('table');
  });
});

describe('objectchip + badge', () => {
  it('ObjectChip renders title + fires onClick', () => {
    const fn = vi.fn();
    render(<ObjectChip title="Dana" typeName="Person" color="violet" onClick={fn} />);
    fireEvent.click(screen.getByText('Dana'));
    expect(fn).toHaveBeenCalled();
  });
  it('ObjectChip applies the type color var', () => {
    render(<ObjectChip title="Q3" color="orange" />);
    const el = screen.getByText('Q3');
    expect(el.getAttribute('style') ?? '').toContain('--type-orange-solid');
  });
  it('ObjectChip is a disabled button when disabled (missing ref)', () => {
    render(<ObjectChip title="Missing" disabled />);
    expect(screen.getByRole('button', { name: 'Missing' })).toBeDisabled();
  });
  it('ObjectChip row: the shared lead of a title goes quiet, the meta and snippet show, actions sit outside the button', () => {
    const fn = vi.fn();
    render(<ObjectChip variant="row" title="Finance · Budgeting" meta="Jul 20" snippet="Monthly limits" actions={<button type="button">Act</button>} onClick={fn} />);
    const main = screen.getByRole('button', { name: /Budgeting/ });
    expect(main.querySelector('.an-obj__prefix')?.textContent).toBe('Finance · ');
    expect(main).toHaveTextContent('Jul 20');
    expect(main).toHaveTextContent('Monthly limits');
    expect(main).not.toContainElement(screen.getByRole('button', { name: 'Act' }));
    fireEvent.click(main);
    expect(fn).toHaveBeenCalled();
  });
  it('splitTitlePrefix splits at the last spaced separator only', () => {
    expect(splitTitlePrefix('Finance · Budgeting')).toEqual(['Finance · ', 'Budgeting']);
    expect(splitTitlePrefix('Work / Hiring / Q3')).toEqual(['Work / Hiring / ', 'Q3']);
    expect(splitTitlePrefix('Volumio4 - Community plugins')).toBeNull();
    expect(splitTitlePrefix('and/or')).toBeNull();
    expect(splitTitlePrefix('Plugins')).toBeNull();
  });
  it('Badge renders variant class + children', () => {
    render(<Badge variant="accent">3</Badge>);
    expect(screen.getByText('3')).toHaveClass('an-badge--accent');
  });
  it('SidebarItem sets aria-current when active', () => {
    render(<SidebarItem label="Sel" active onClick={() => {}} />);
    expect(screen.getByRole('button', { name: 'Sel' })).toHaveAttribute('aria-current', 'true');
  });
});

describe('DueBadge', () => {
  it('is red when late, quiet once the task is done', () => {
    const { rerender } = render(<DueBadge due="2026-11-20" today="2026-11-27" />);
    expect(screen.getByText(/Nov 20/).className).toContain('an-badge--danger');
    rerender(<DueBadge due="2026-11-20" today="2026-11-27" done />);
    expect(screen.getByText(/Nov 20/).className).toContain('an-badge--neutral');
  });
});

describe('Tag', () => {
  it('clickable + removable renders two sibling buttons, never nested', () => {
    const onClick = vi.fn();
    const onRemove = vi.fn();
    const { container } = render(<Tag label="work" onClick={onClick} onRemove={onRemove} />);
    expect(container.querySelector('button button')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Remove tag' }));
    expect(onRemove).toHaveBeenCalled();
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe('SidebarItem focus', () => {
  it('a pointer click does not leave keyboard focus (and its ring) on the row; Enter does', () => {
    render(<SidebarItem label="Inbox" onClick={() => {}} />);
    const row = screen.getByRole('button', { name: /inbox/i });
    row.focus();
    fireEvent.click(row, { detail: 1 });
    expect(document.activeElement).not.toBe(row);
    row.focus();
    fireEvent.click(row, { detail: 0 }); // keyboard activation
    expect(document.activeElement).toBe(row);
  });
});
