import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { ReadChips } from './ReadChips';
import type { Group, PropMeta } from '../../../lib/collections/types';

const reg: Record<string, PropMeta> = {
  status: { id: 'status', label: 'Status', kind: 'label', options: ['Todo', 'Done'] },
  tags: { id: 'tags', label: 'Tags', kind: 'tags' },
};

describe('ReadChips', () => {
  it('renders a single rule leaf with prop label, op, and value', () => {
    const node: Group = {
      id: 'g',
      op: 'and',
      rules: [{ id: 'r1', prop: 'status', cmp: 'is', value: 'Todo' }],
    };
    render(<ReadChips node={node} reg={reg} />);
    expect(screen.getByText('Status')).toBeInTheDocument();
    expect(screen.getByText(/is/)).toBeInTheDocument();
    expect(screen.getByText('Todo')).toBeInTheDocument();
  });

  it('renders AND tree: status is Todo + tags has launch', () => {
    const node: Group = {
      id: 'g',
      op: 'and',
      rules: [
        { id: 'r1', prop: 'status', cmp: 'is', value: 'Todo' },
        { id: 'r2', prop: 'tags', cmp: 'has', value: 'launch' },
      ],
    };
    render(<ReadChips node={node} reg={reg} />);
    expect(screen.getByText('Status')).toBeInTheDocument();
    expect(screen.getByText('Todo')).toBeInTheDocument();
    expect(screen.getByText('Tags')).toBeInTheDocument();
    expect(screen.getByText('launch')).toBeInTheDocument();
  });

  it('renders the connector word (and) between rules', () => {
    const node: Group = {
      id: 'g',
      op: 'and',
      rules: [
        { id: 'r1', prop: 'status', cmp: 'is', value: 'Todo' },
        { id: 'r2', prop: 'tags', cmp: 'has', value: 'launch' },
      ],
    };
    render(<ReadChips node={node} reg={reg} />);
    expect(screen.getByText('and')).toBeInTheDocument();
  });

  it('renders nested group with parens when depth > 0', () => {
    const inner: Group = { id: 'g2', op: 'or', rules: [{ id: 'r1', prop: 'tags', cmp: 'has', value: 'launch' }] };
    const outer: Group = { id: 'g1', op: 'and', rules: [{ id: 'r0', prop: 'status', cmp: 'is', value: 'Todo' }, inner] };
    const { container } = render(<ReadChips node={outer} reg={reg} />);
    // The inner group (depth=1) should wrap in parens
    expect(container.textContent).toContain('(');
    expect(container.textContent).toContain(')');
  });

  it('uses prop key as fallback when reg entry is missing', () => {
    const node: Group = {
      id: 'g',
      op: 'and',
      rules: [{ id: 'r1', prop: 'unknown_prop', cmp: 'is', value: 'x' }],
    };
    render(<ReadChips node={node} reg={reg} />);
    expect(screen.getByText('unknown_prop')).toBeInTheDocument();
  });

  it('omits value italic when ruleValueLabel returns empty string', () => {
    const node: Group = {
      id: 'g',
      op: 'and',
      rules: [{ id: 'r1', prop: 'status', cmp: 'empty' }],
    };
    const { container } = render(<ReadChips node={node} reg={reg} />);
    expect(container.querySelector('i')).toBeNull();
  });
});
