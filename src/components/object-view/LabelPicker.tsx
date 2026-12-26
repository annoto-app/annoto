import { useState, type ReactElement } from 'react';
import { Plus, X } from '../../lib/icons/ui';
import { Badge } from '../ui/Badge';
import { ListPicker, type PickOption } from '../ui/ListPicker';
import { Popover } from '../ui/Popover';

interface Props {
  label: string;
  value: string;
  choices: string[];
  onPick: (choice: string | null) => void;
  onClose: (refocus: boolean) => void;
  /** Adds a choice to the property itself, for every object of the type. */
  onAddChoice?: (choice: string) => void;
}

/** ids of the rows that are not a choice; a choice's id is `=` and its text. */
const CREATE = 'create';
const CLEAR = 'clear';

/** A label's choices as the chips they become: type to find one, or to add one the property doesn't have yet. */
export function LabelPicker({ label, value, choices, onPick, onClose, onAddChoice }: Props): ReactElement {
  const [query, setQuery] = useState('');
  const typed = query.trim();
  // A value whose choice was since removed is still the value: listed, so it can be seen and changed.
  const all = value && !choices.includes(value) ? [value, ...choices] : choices;
  const found = all.filter((c) => c.toLowerCase().includes(typed.toLowerCase()));
  const isNew = typed !== '' && !all.some((c) => c.toLowerCase() === typed.toLowerCase());
  const options: PickOption[] = [
    ...found.map((c) => ({ id: `=${c}`, content: <Badge pill>{c}</Badge>, current: c === value })),
    ...(isNew && onAddChoice ? [{ id: CREATE, separated: true, content: <><Plus size={14} aria-hidden="true" /> Add <Badge pill>{typed}</Badge></> }] : []),
    ...(value && typed === '' ? [{ id: CLEAR, separated: true, content: <><X size={14} aria-hidden="true" /> Clear</> }] : []),
  ];

  const pick = (id: string): void => {
    if (id === CREATE) { onAddChoice?.(typed); onPick(typed); }
    else onPick(id === CLEAR ? null : id.slice(1));
    onClose(true);
  };

  return (
    <Popover label={label} onClose={onClose}>
      <ListPicker label={label} placeholder={onAddChoice ? 'Find or add a choice…' : 'Find a choice…'} query={query} onQuery={setQuery}
        options={options} onPick={pick} empty={typed ? `No choice matches “${typed}”` : 'This label has no choices yet'} />
    </Popover>
  );
}
