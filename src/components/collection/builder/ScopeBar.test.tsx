import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ScopeBar } from './ScopeBar';
import type { SourceDef } from '../../../lib/collections/types';

const TYPES = [
  { id: 'page', name: 'Page' },
  { id: 'note', name: 'Note' },
  { id: 'task', name: 'Task' },
];

describe('ScopeBar', () => {
  let onChange: (s: SourceDef) => void;

  beforeEach(() => {
    onChange = vi.fn() as unknown as (s: SourceDef) => void;
  });

  it('renders "From" label and the source select', () => {
    render(<ScopeBar source={{ entity: 'object', typeIds: 'any' }} types={TYPES} onChange={onChange} />);
    expect(screen.getByText('From')).toBeInTheDocument();
    expect(screen.getByLabelText('Source')).toHaveValue('object');
  });

  it('source select reflects the block entity', () => {
    render(<ScopeBar source={{ entity: 'block' }} types={TYPES} onChange={onChange} />);
    expect(screen.getByLabelText('Source')).toHaveValue('block');
  });

  it('switching to Todo blocks calls onChange with {entity:"block"}', () => {
    render(<ScopeBar source={{ entity: 'object', typeIds: 'any' }} types={TYPES} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Source'), { target: { value: 'block' } });
    expect(onChange).toHaveBeenCalledWith({ entity: 'block' });
  });

  it('switching to Objects calls onChange with {entity:"object", typeIds:"any"}', () => {
    render(<ScopeBar source={{ entity: 'block' }} types={TYPES} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Source'), { target: { value: 'object' } });
    expect(onChange).toHaveBeenCalledWith({ entity: 'object', typeIds: 'any' });
  });

  it('checks "All types" when typeIds is any', () => {
    render(<ScopeBar source={{ entity: 'object', typeIds: 'any' }} types={TYPES} onChange={onChange} />);
    expect(screen.getByLabelText('All types')).toBeChecked();
  });

  it('checks the selected types when typeIds is an array', () => {
    render(<ScopeBar source={{ entity: 'object', typeIds: ['page', 'note'] }} types={TYPES} onChange={onChange} />);
    expect(screen.getByLabelText('Page')).toBeChecked();
    expect(screen.getByLabelText('Note')).toBeChecked();
    expect(screen.getByLabelText('Task')).not.toBeChecked();
  });

  it('does not show the type list when entity is block', () => {
    render(<ScopeBar source={{ entity: 'block' }} types={TYPES} onChange={onChange} />);
    expect(screen.queryByLabelText('All types')).not.toBeInTheDocument();
  });

  it('toggling a type adds it to the typeIds array', () => {
    render(<ScopeBar source={{ entity: 'object', typeIds: 'any' }} types={TYPES} onChange={onChange} />);
    fireEvent.click(screen.getByLabelText('Page'));
    expect(onChange).toHaveBeenCalledWith({ entity: 'object', typeIds: ['page'] });
  });

  it('toggling a second type appends to the typeIds array', () => {
    render(<ScopeBar source={{ entity: 'object', typeIds: ['page'] }} types={TYPES} onChange={onChange} />);
    fireEvent.click(screen.getByLabelText('Note'));
    expect(onChange).toHaveBeenCalledWith({ entity: 'object', typeIds: ['page', 'note'] });
  });

  it('toggling off the only selected type falls back to "any"', () => {
    render(<ScopeBar source={{ entity: 'object', typeIds: ['page'] }} types={TYPES} onChange={onChange} />);
    fireEvent.click(screen.getByLabelText('Page'));
    expect(onChange).toHaveBeenCalledWith({ entity: 'object', typeIds: 'any' });
  });

  it('"All types" resets typeIds to "any"', () => {
    render(<ScopeBar source={{ entity: 'object', typeIds: ['page', 'note'] }} types={TYPES} onChange={onChange} />);
    fireEvent.click(screen.getByLabelText('All types'));
    expect(onChange).toHaveBeenCalledWith({ entity: 'object', typeIds: 'any' });
  });
});
