import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { PropertyDef, AnnotoObject } from '../../types/domain';
import { PropertyValueRow } from './PropertyValueRow';

const textDef: PropertyDef = { id: 'p1', name: 'Author', kind: 'text' };
const numDef: PropertyDef = { id: 'p2', name: 'Pages', kind: 'number' };
const boolDef: PropertyDef = { id: 'p3', name: 'Read', kind: 'checkbox' };
const labelDef: PropertyDef = { id: 'p4', name: 'Genre', kind: 'label', choices: ['Sci-Fi', 'Fantasy'] };

const objDef: PropertyDef = { id: 'p5', name: 'People', kind: 'object' };
const alice: AnnotoObject = { id: 'a1', typeId: 'person', title: 'Alice', properties: null, inbox: false, createdAt: '', updatedAt: '' };
const bob: AnnotoObject = { id: 'b1', typeId: 'person', title: 'Bob', properties: null, inbox: false, createdAt: '', updatedAt: '' };

describe('PropertyValueRow', () => {
  it('reveals an input on click and commits a text value on blur', () => {
    const onSetValue = vi.fn();
    render(<PropertyValueRow def={textDef} value="" onSetValue={onSetValue} />);
    // Value is display-only until the cell is clicked into edit mode.
    expect(screen.queryByLabelText(/Author/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Author'));
    const input = screen.getByLabelText(/Author/);
    fireEvent.change(input, { target: { value: 'Asimov' } });
    fireEvent.blur(input);
    expect(onSetValue).toHaveBeenCalledWith('p1', 'Asimov');
  });

  it('commits a number value coerced to a number', () => {
    const onSetValue = vi.fn();
    render(<PropertyValueRow def={numDef} value={null} onSetValue={onSetValue} />);
    fireEvent.click(screen.getByText('Pages'));
    const input = screen.getByLabelText(/Pages/);
    fireEvent.change(input, { target: { value: '320' } });
    fireEvent.blur(input);
    expect(onSetValue).toHaveBeenCalledWith('p2', 320);
  });

  it('checkbox renders a TriCheckbox and cycling advances open→doing→done', () => {
    const onSetValue = vi.fn();
    // Start with unset (undefined) — coerces to 'open'
    const { rerender } = render(<PropertyValueRow def={boolDef} value={undefined} onSetValue={onSetValue} />);
    // There should be a checkbox (role=checkbox from TriCheckbox/Checkbox internals)
    const cb = screen.getByRole('checkbox', { name: /Read/i });
    expect(cb).toBeInTheDocument();
    // Click → onSetValue called with 'doing' (nextTaskState('open'))
    fireEvent.click(cb);
    expect(onSetValue).toHaveBeenCalledWith('p3', 'doing');

    // Simulate parent updating value to 'doing'; click again → 'done'
    rerender(<PropertyValueRow def={boolDef} value={'doing' as unknown as boolean} onSetValue={onSetValue} />);
    fireEvent.click(screen.getByRole('checkbox', { name: /Read/i }));
    expect(onSetValue).toHaveBeenCalledWith('p3', 'done');

    // Simulate parent updating value to 'done'; click again → 'open'
    rerender(<PropertyValueRow def={boolDef} value={'done' as unknown as boolean} onSetValue={onSetValue} />);
    fireEvent.click(screen.getByRole('checkbox', { name: /Read/i }));
    expect(onSetValue).toHaveBeenCalledWith('p3', 'open');
  });

  it('checkbox legacy boolean true value renders as done', () => {
    render(<PropertyValueRow def={boolDef} value={true} onSetValue={vi.fn()} />);
    const cb = screen.getByRole('checkbox', { name: /Read/i });
    expect((cb as HTMLInputElement).checked).toBe(true);
  });

  it('shows a date for reading, not as an ISO stamp', () => {
    const dateDef: PropertyDef = { id: 'p7', name: 'Due', kind: 'date' };
    render(<PropertyValueRow def={dateDef} value="2099-12-02" onSetValue={vi.fn()} />);
    expect(screen.getByText('Dec 2, 2099')).toBeInTheDocument();
  });

  it('shows a label value as a chip', () => {
    render(<PropertyValueRow def={labelDef} value="Fantasy" onSetValue={vi.fn()} />);
    expect(screen.getByText('Fantasy').closest('.an-badge')).not.toBeNull();
  });

  it('reveals a label select on click with the choices and commits on change', () => {
    const onSetValue = vi.fn();
    render(<PropertyValueRow def={labelDef} value="" onSetValue={onSetValue} />);
    fireEvent.click(screen.getByText('Genre'));
    const select = screen.getByLabelText(/Genre/);
    fireEvent.change(select, { target: { value: 'Fantasy' } });
    expect(onSetValue).toHaveBeenCalledWith('p4', 'Fantasy');
  });

  it('renders a chip per referenced object with the resolved title', () => {
    render(
      <PropertyValueRow
        def={objDef}
        value={['a1']}
        onSetValue={vi.fn()}
        objects={[alice, bob]}
        searchObjects={vi.fn().mockResolvedValue([])}
        onNavigate={vi.fn()}
      />,
    );
    expect(screen.getByText('Alice')).toBeInTheDocument();
  });

  it('removing a chip commits the value without that id', () => {
    const onSetValue = vi.fn();
    render(
      <PropertyValueRow
        def={objDef}
        value={['a1', 'b1']}
        onSetValue={onSetValue}
        objects={[alice, bob]}
        searchObjects={vi.fn().mockResolvedValue([])}
        onNavigate={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByLabelText('Remove Alice'));
    expect(onSetValue).toHaveBeenCalledWith('p5', ['b1']);
  });

  it('selecting a search result appends its id', async () => {
    const onSetValue = vi.fn();
    const searchObjects = vi.fn().mockResolvedValue([bob]);
    render(
      <PropertyValueRow
        def={objDef}
        value={['a1']}
        onSetValue={onSetValue}
        objects={[alice, bob]}
        searchObjects={searchObjects}
        onNavigate={vi.fn()}
      />,
    );
    expect(screen.queryByLabelText('Find People')).not.toBeInTheDocument(); // no idle search box
    fireEvent.click(screen.getByRole('button', { name: 'Add People' }));
    fireEvent.change(screen.getByLabelText('Find People'), { target: { value: 'Bo' } });
    const option = await screen.findByText('Bob');
    fireEvent.click(option);
    expect(onSetValue).toHaveBeenCalledWith('p5', ['a1', 'b1']);
  });

  it('filters picker results to the target type when set', async () => {
    const onSetValue = vi.fn();
    const personObjDef: PropertyDef = { id: 'p6', name: 'People', kind: 'object', targetTypeId: 'person' };
    const widget: AnnotoObject = { id: 'w1', typeId: 'gadget', title: 'Widget', properties: null, inbox: false, createdAt: '', updatedAt: '' };
    const searchObjects = vi.fn().mockResolvedValue([bob, widget]);
    render(
      <PropertyValueRow
        def={personObjDef}
        value={[]}
        onSetValue={onSetValue}
        objects={[bob, widget]}
        searchObjects={searchObjects}
        onNavigate={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add People' }));
    fireEvent.change(screen.getByLabelText('Find People'), { target: { value: 'x' } });
    expect(await screen.findByText('Bob')).toBeInTheDocument();
    expect(screen.queryByText('Widget')).not.toBeInTheDocument();
  });

  it('renders a missing reference as a muted, non-navigating chip', () => {
    const onNavigate = vi.fn();
    render(
      <PropertyValueRow
        def={objDef}
        value={['gone']}
        onSetValue={vi.fn()}
        objects={[alice]}
        searchObjects={vi.fn().mockResolvedValue([])}
        onNavigate={onNavigate}
      />,
    );
    const chip = screen.getByText('Deleted');
    fireEvent.click(chip);
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('lets the person clear a reference to a deleted object', () => {
    const onSetValue = vi.fn();
    render(<PropertyValueRow def={objDef} value={['a1', 'gone']} onSetValue={onSetValue} objects={[alice]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove deleted object' }));
    expect(onSetValue).toHaveBeenCalledWith('p5', ['a1']);
  });

  it('names a reference to an object in the Trash and offers to restore it', () => {
    const onRestore = vi.fn();
    const onNavigate = vi.fn();
    render(
      <PropertyValueRow
        def={objDef}
        value={['gone']}
        onSetValue={vi.fn()}
        objects={[alice]}
        trash={[{ id: 'gone', title: 'Carol', typeId: 'person', deletedAt: '2026-12-01T10:00:00.000Z' }]}
        onRestore={onRestore}
        onNavigate={onNavigate}
      />,
    );
    expect(screen.queryByText('Deleted')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Carol'));
    expect(onNavigate).not.toHaveBeenCalled();
    expect(screen.getByText('In Trash')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Restore Carol' }));
    expect(onRestore).toHaveBeenCalledWith('gone');
  });
});
