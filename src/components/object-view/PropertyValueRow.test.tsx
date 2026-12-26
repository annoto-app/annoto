import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { PropertyDef, AnnotoObject, ObjectType } from '../../types/domain';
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
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Author'));
    const input = screen.getByRole('textbox', { name: 'Author' });
    fireEvent.change(input, { target: { value: 'Asimov' } });
    fireEvent.blur(input);
    expect(onSetValue).toHaveBeenCalledWith('p1', 'Asimov');
  });

  it('commits a number value coerced to a number', () => {
    const onSetValue = vi.fn();
    render(<PropertyValueRow def={numDef} value={null} onSetValue={onSetValue} />);
    fireEvent.click(screen.getByText('Pages'));
    const input = screen.getByRole('spinbutton', { name: 'Pages' });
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

  it('picks a label from its choices, shown as chips', () => {
    const onSetValue = vi.fn();
    render(<PropertyValueRow def={labelDef} value="Sci-Fi" onSetValue={onSetValue} />);
    fireEvent.click(screen.getByRole('button', { name: 'Genre Sci-Fi' }));
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Sci-Fi', 'Fantasy', ' Clear']);
    fireEvent.click(screen.getByRole('option', { name: 'Fantasy' }));
    expect(onSetValue).toHaveBeenCalledWith('p4', 'Fantasy');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(screen.getByRole('button', { name: /^Genre/ })).toHaveFocus();
  });

  it('finds a label choice from the keyboard, and adds one the property lacks', () => {
    const onSetValue = vi.fn();
    const onAddChoice = vi.fn();
    render(<PropertyValueRow def={labelDef} value="" onSetValue={onSetValue} onAddChoice={onAddChoice} />);
    const open = () => { fireEvent.click(screen.getByRole('button', { name: /^Genre/ })); return screen.getByRole('combobox', { name: 'Genre' }); };
    let field = open();
    fireEvent.change(field, { target: { value: 'fan' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onSetValue).toHaveBeenLastCalledWith('p4', 'Fantasy');
    field = open();
    fireEvent.change(field, { target: { value: 'Memoir' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onAddChoice).toHaveBeenCalledWith('p4', 'Memoir');
    expect(onSetValue).toHaveBeenLastCalledWith('p4', 'Memoir');
    field = open();
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onSetValue).toHaveBeenCalledTimes(2);
  });

  it('clears a label', () => {
    const onSetValue = vi.fn();
    render(<PropertyValueRow def={labelDef} value="Fantasy" onSetValue={onSetValue} />);
    fireEvent.click(screen.getByRole('button', { name: /^Genre/ }));
    fireEvent.click(screen.getByRole('option', { name: 'Clear' }));
    expect(onSetValue).toHaveBeenCalledWith('p4', ''); // how an empty label has always been stored
  });

  it('picks a date typed in words, or a day of the month', () => {
    const onSetValue = vi.fn();
    const due: PropertyDef = { id: 'p7', name: 'Due', kind: 'date' };
    render(<PropertyValueRow def={due} value="2099-12-02" onSetValue={onSetValue} />);
    const open = () => fireEvent.click(screen.getByRole('button', { name: 'Due Dec 2, 2099' }));
    open();
    const field = () => screen.getByRole('textbox', { name: 'Due' });
    fireEvent.change(field(), { target: { value: 'dec 24 2099' } });
    expect(screen.getByText('Thursday, December 24, 2099')).toBeInTheDocument();
    fireEvent.keyDown(field(), { key: 'Enter' });
    expect(onSetValue).toHaveBeenLastCalledWith('p7', '2099-12-24');
    open();
    // Days sit under their names, from the day weeks start on.
    expect([...document.querySelectorAll('.an-date__dow')].map((el) => el.textContent).join('')).toBe('MTWTFSS');
    expect(document.querySelector('.an-date__day')).toHaveAccessibleName('Monday, November 30, 2099');
    fireEvent.click(screen.getByRole('button', { name: 'Monday, December 7, 2099' }));
    expect(onSetValue).toHaveBeenLastCalledWith('p7', '2099-12-07');
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(onSetValue).toHaveBeenLastCalledWith('p7', '');
  });

  it('Esc in a text value keeps what was there', () => {
    const onSetValue = vi.fn();
    render(<PropertyValueRow def={textDef} value="Asimov" onSetValue={onSetValue} />);
    fireEvent.click(screen.getByText('Asimov'));
    const input = screen.getByRole('textbox', { name: 'Author' });
    fireEvent.change(input, { target: { value: 'typo' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onSetValue).not.toHaveBeenCalled();
    expect(screen.getByText('Asimov')).toBeInTheDocument();
  });

  it('renders a chip per referenced object with the resolved title', () => {
    render(
      <PropertyValueRow
        def={objDef}
        value={['a1']}
        onSetValue={vi.fn()}
        objects={[alice, bob]}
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
        onNavigate={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByLabelText('Remove Alice'));
    expect(onSetValue).toHaveBeenCalledWith('p5', ['b1']);
  });

  it('selecting a search result appends its id', async () => {
    const onSetValue = vi.fn();
    render(
      <PropertyValueRow
        def={objDef}
        value={['a1']}
        onSetValue={onSetValue}
        objects={[alice, bob]}
        onNavigate={vi.fn()}
      />,
    );
    expect(screen.queryByLabelText('Find People')).not.toBeInTheDocument(); // no idle search box
    fireEvent.click(screen.getByRole('button', { name: 'Add People' }));
    fireEvent.change(screen.getByLabelText('Find People'), { target: { value: 'Bo' } });
    fireEvent.click(screen.getByText('Bob'));
    expect(onSetValue).toHaveBeenCalledWith('p5', ['a1', 'b1']);
  });

  it('filters picker results to the target type when set', async () => {
    const onSetValue = vi.fn();
    const personObjDef: PropertyDef = { id: 'p6', name: 'People', kind: 'object', targetTypeId: 'person' };
    const widget: AnnotoObject = { id: 'w1', typeId: 'gadget', title: 'Widget', properties: null, inbox: false, createdAt: '', updatedAt: '' };
    render(
      <PropertyValueRow
        def={personObjDef}
        value={[]}
        onSetValue={onSetValue}
        objects={[bob, widget]}
        onNavigate={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add People' }));
    // Before anything is typed: the last changed of the property's type.
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Bob']);
    fireEvent.change(screen.getByLabelText('Find People'), { target: { value: 'widg' } });
    expect(screen.queryByText('Widget')).not.toBeInTheDocument();
  });

  it('makes the object that was missing and links it, from the keyboard', async () => {
    const onSetValue = vi.fn();
    const onCreateObject = vi.fn().mockResolvedValue('new-1');
    const personType = { id: 'person', name: 'Person', icon: 'user', color: 'violet', properties: [] } as unknown as ObjectType;
    render(<PropertyValueRow def={{ ...objDef, targetTypeId: 'person' }} value={['a1']} onSetValue={onSetValue} objects={[alice, bob]} objectTypes={[personType]} onCreateObject={onCreateObject} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add People' }));
    const field = screen.getByLabelText('Find People');
    fireEvent.change(field, { target: { value: 'Carol' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onCreateObject).toHaveBeenCalledWith('Carol', 'person');
    await waitFor(() => expect(onSetValue).toHaveBeenCalledWith('p5', ['a1', 'new-1']));
  });

  it('renders a missing reference as a muted, non-navigating chip', () => {
    const onNavigate = vi.fn();
    render(
      <PropertyValueRow
        def={objDef}
        value={['gone']}
        onSetValue={vi.fn()}
        objects={[alice]}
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
