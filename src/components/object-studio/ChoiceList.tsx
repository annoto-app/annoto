import { useRef, useState, type ReactElement } from 'react';
import { X } from '../../lib/icons/ui';
import { parseChoices } from '../../lib/types/propertyKinds';
import { movedTo, useDragOrder } from './useDragOrder';

interface Props {
  /** The label property's name, for screen readers. */
  of: string;
  choices: readonly string[];
  onChange: (edit: (choices: string[]) => string[]) => void;
}

/** A label's choices, as the chips they are on an object. Their order is the order of a board's columns. */
export function ChoiceList({ of, choices, onChange }: Props): ReactElement {
  const [typed, setTyped] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const order = useDragOrder(choices, (choice, to) => onChange((all) => movedTo(all, (c) => c === choice, to)), 'x');

  // A comma adds too, so a list typed or pasted becomes one chip for each.
  function add(text: string): void {
    const added = parseChoices(text);
    setTyped('');
    if (added.some((c) => !choices.includes(c))) onChange((all) => [...all, ...added.filter((c) => !all.includes(c))]);
  }

  return (
    <ul className="choices" aria-label={`Choices of ${of}`}>
      {choices.map((c) => (
        <li key={c} className="choice" data-order-item="" {...order.item(c)} {...order.handle(c)}>
          {c}
          <button type="button" className="choice__rm" aria-label={`Remove choice ${c}`} onClick={() => { onChange((all) => all.filter((x) => x !== c)); field.current?.focus({ preventScroll: true }); }}><X size={12} aria-hidden="true" /></button>
        </li>
      ))}
      <li>
        <input ref={field} className="quiet-field choice__add" aria-label="Add a choice" placeholder="Add a choice" value={typed}
          onChange={(e) => { if (e.target.value.includes(',')) add(e.target.value); else setTyped(e.target.value); }}
          onBlur={() => add(typed)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); add(typed); }
            if (e.key === 'Escape') { e.stopPropagation(); setTyped(''); }
          }} />
      </li>
    </ul>
  );
}
