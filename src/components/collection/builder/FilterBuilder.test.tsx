import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { FilterBuilder } from './FilterBuilder';
import type { SourceDef, Group } from '../../../lib/collections/types';
import type { ObjectType } from '../../../types/domain';

const objectTypes: ObjectType[] = [
  {
    id: 'page',
    name: 'Page',
    icon: null,
    color: null,
    isBuiltin: false,
    createdAt: '',
    updatedAt: '',
    properties: [
      { id: 'status', name: 'Status', kind: 'label', choices: ['Todo', 'Done'] },
    ],
  },
];

const source: SourceDef = { entity: 'object', typeIds: ['page'] };
const filter: Group = {
  id: 'g',
  op: 'and',
  rules: [{ id: 'r', prop: 'status', cmp: 'is', value: 'Todo' }],
};

describe('FilterBuilder', () => {
  it('renders ScopeBar "From" label', () => {
    render(
      <FilterBuilder
        source={source}
        filter={filter}
        objectTypes={objectTypes}
        onSource={vi.fn()}
        onFilter={vi.fn()}
      />
    );
    expect(screen.getByText('From')).toBeInTheDocument();
  });

  it('renders the rule property select (Status)', () => {
    render(
      <FilterBuilder
        source={source}
        filter={filter}
        objectTypes={objectTypes}
        onSource={vi.fn()}
        onFilter={vi.fn()}
      />
    );
    // GroupNode → RuleChips renders a native Property select
    expect(screen.getByLabelText('Property')).toHaveValue('status');
  });

  it('changing entity calls onSource', () => {
    const onSource = vi.fn();
    render(
      <FilterBuilder
        source={source}
        filter={filter}
        objectTypes={objectTypes}
        onSource={onSource}
        onFilter={vi.fn()}
      />
    );
    fireEvent.change(screen.getByLabelText('Source'), { target: { value: 'block' } });
    expect(onSource).toHaveBeenCalledWith({ entity: 'block' });
  });

  it('editing a rule condition calls onFilter with an updater', () => {
    const onFilter = vi.fn();
    render(
      <FilterBuilder
        source={source}
        filter={filter}
        objectTypes={objectTypes}
        onSource={vi.fn()}
        onFilter={onFilter}
      />
    );
    // Change the operator select from "is" to "is not"
    fireEvent.change(screen.getByLabelText('Operator'), { target: { value: 'is_not' } });
    expect(onFilter).toHaveBeenCalledOnce();
    const updater = onFilter.mock.calls[0][0] as (t: Group) => Group;
    expect(typeof updater).toBe('function');
    const result = updater(filter);
    expect(result).not.toBe(filter);
  });

  it('renders the GroupNode match connector buttons (AND/OR)', () => {
    render(
      <FilterBuilder
        source={source}
        filter={filter}
        objectTypes={objectTypes}
        onSource={vi.fn()}
        onFilter={vi.fn()}
      />
    );
    expect(screen.getByRole('button', { name: /^and$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^or$/i })).toBeInTheDocument();
  });
});
