import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { PropertyDef, ObjectType } from '../../types/domain';
import { PropertyDefRow } from './PropertyDefRow';

const base: PropertyDef = { id: 'p1', name: 'Author', kind: 'text' };

const personType: ObjectType = {
  id: 'person', name: 'Person', icon: null, color: null,
  isBuiltin: false, properties: [], createdAt: '', updatedAt: '',
};

describe('PropertyDefRow', () => {
  it('edits the name and fires onChange', () => {
    const onChange = vi.fn();
    render(<PropertyDefRow def={base} onChange={onChange} onRemove={() => {}} objectTypes={[]} />);
    fireEvent.change(screen.getByLabelText(/property name/i), { target: { value: 'Writer' } });
    expect(onChange).toHaveBeenCalledWith({ ...base, name: 'Writer' });
  });

  it('shows the choices input only for label kind', () => {
    const { rerender } = render(<PropertyDefRow def={base} onChange={() => {}} onRemove={() => {}} objectTypes={[]} />);
    expect(screen.queryByLabelText(/choices/i)).toBeNull();
    rerender(<PropertyDefRow def={{ id: 'p1', name: 'Genre', kind: 'label', choices: ['A'] }} onChange={() => {}} onRemove={() => {}} objectTypes={[]} />);
    expect(screen.getByLabelText(/choices/i)).toBeInTheDocument();
  });

  it('fires onRemove', () => {
    const onRemove = vi.fn();
    render(<PropertyDefRow def={base} onChange={() => {}} onRemove={onRemove} objectTypes={[]} />);
    fireEvent.click(screen.getByRole('button', { name: /remove property/i }));
    expect(onRemove).toHaveBeenCalled();
  });

  it('shows a target-type select only for the object kind and sets targetTypeId', () => {
    const onChange = vi.fn();
    const objDef: PropertyDef = { id: 'p1', name: 'People', kind: 'object' };
    render(<PropertyDefRow def={objDef} onChange={onChange} onRemove={vi.fn()} objectTypes={[personType]} />);
    const select = screen.getByLabelText('Target type');
    fireEvent.change(select, { target: { value: 'person' } });
    expect(onChange).toHaveBeenCalledWith({ ...objDef, targetTypeId: 'person' });
  });

  it('hides the target-type select for non-object kinds', () => {
    const textDef: PropertyDef = { id: 'p1', name: 'Author', kind: 'text' };
    render(<PropertyDefRow def={textDef} onChange={vi.fn()} onRemove={vi.fn()} objectTypes={[personType]} />);
    expect(screen.queryByLabelText('Target type')).not.toBeInTheDocument();
  });
});
