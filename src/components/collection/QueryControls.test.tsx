import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { GroupBody, SortBody } from './QueryControls';
import type { PropMeta } from '../../lib/collections/types';

const REG: Record<string, PropMeta> = {
  title: { id: 'title', label: 'Title', kind: 'text' },
  status: { id: 'status', label: 'Status', kind: 'label', options: ['a', 'b'] },
  tags: { id: 'tags', label: 'Tags', kind: 'tags' },
  project: { id: 'project', label: 'Project', kind: 'object' },
};

describe('GroupBody', () => {
  it('lists None plus the groupable props, marking the current selection', () => {
    const onGroup = vi.fn();
    render(<GroupBody reg={REG} group={['status']} onGroup={onGroup} close={() => {}} />);
    expect(screen.getByText('None')).toBeTruthy();
    expect(screen.getByText('Status')).toBeTruthy();
    expect(screen.getByText('Tags')).toBeTruthy();
    expect(screen.getByText('Project')).toBeTruthy(); // object-relation props are groupable
    // text-kind props are not groupable
    expect(screen.queryByText('Title')).toBeNull();
    expect(screen.getByText('Status').closest('button')).toHaveClass('on');
    expect(screen.getByText('None').closest('button')).not.toHaveClass('on');
  });

  it('selects a group prop and closes', () => {
    const onGroup = vi.fn();
    const close = vi.fn();
    render(<GroupBody reg={REG} group={[]} onGroup={onGroup} close={close} />);
    fireEvent.click(screen.getByText('Tags'));
    expect(onGroup).toHaveBeenCalledWith(['tags']);
    expect(close).toHaveBeenCalled();
  });

  it('clears grouping via None', () => {
    const onGroup = vi.fn();
    render(<GroupBody reg={REG} group={['status']} onGroup={onGroup} close={() => {}} />);
    fireEvent.click(screen.getByText('None'));
    expect(onGroup).toHaveBeenCalledWith([]);
  });
});

describe('SortBody', () => {
  it('appends a sort level using the first prop', () => {
    const onSort = vi.fn();
    render(<SortBody reg={REG} sort={[]} onSort={onSort} />);
    fireEvent.click(screen.getByRole('button', { name: /add sort/i }));
    expect(onSort).toHaveBeenCalledWith([{ prop: 'title', dir: 'asc' }]);
  });

  it('toggles a level direction and removes a level', () => {
    const onSort = vi.fn();
    render(<SortBody reg={REG} sort={[{ prop: 'status', dir: 'asc' }]} onSort={onSort} />);
    fireEvent.click(screen.getByLabelText(/direction/i));
    expect(onSort).toHaveBeenCalledWith([{ prop: 'status', dir: 'desc' }]);
    fireEvent.click(screen.getByRole('button', { name: 'Remove sort' }));
    expect(onSort).toHaveBeenCalledWith([]);
  });
});
