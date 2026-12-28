import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode } from 'react';
import { isPhone } from '../../hooks/usePhone';
import { Check } from '../../lib/icons/ui';
import { Input } from './Input';

export interface PickOption {
  id: string;
  /** The row: a chip, an icon and a title. */
  content: ReactNode;
  /** The one the field has now. */
  current?: boolean;
  /** A line above it: set apart from the choices before (Create, Clear). */
  separated?: boolean;
}

interface ListPickerProps {
  /** The field's name to screen readers. */
  label: string;
  placeholder: string;
  query: string;
  onQuery: (query: string) => void;
  options: PickOption[];
  onPick: (id: string) => void;
  /** Said when there is nothing to choose. */
  empty: string;
}

/** A field over a list, in a Popover: type to narrow it, ↑ ↓ to move, ↵ to choose. */
export function ListPicker({ label, placeholder, query, onQuery, options, onPick, empty }: ListPickerProps): ReactElement {
  const listId = useId();
  const list = useRef<HTMLUListElement>(null);
  const start = Math.max(0, options.findIndex((o) => o.current));
  const [active, setActive] = useState(start);
  const at = Math.min(active, options.length - 1);

  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [at, options.length]);

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>): void {
    if (e.nativeEvent.isComposing) return;
    const n = options.length;
    if (e.key === 'ArrowDown' && n) setActive((at + 1) % n);
    else if (e.key === 'ArrowUp' && n) setActive((at + n - 1) % n);
    else if (e.key === 'Enter' && options[at]) onPick(options[at].id);
    else return;
    e.preventDefault();
  }

  return (
    <>
      <Input size="sm" autoFocus={!isPhone()} role="combobox" aria-label={label} aria-expanded aria-autocomplete="list" aria-controls={listId}
        aria-activedescendant={options[at] ? `${listId}-${at}` : undefined}
        placeholder={placeholder} value={query} onChange={(e) => { onQuery(e.target.value); setActive(0); }} onKeyDown={onKeyDown} />
      {options.length === 0 ? <p className="an-pop__empty">{empty}</p> : null}
      <ul ref={list} role="listbox" id={listId} aria-label="Choices" className="an-pop__list">
        {options.map((o, i) => (
          <li key={o.id} role="option" id={`${listId}-${i}`} aria-selected={i === at} className={o.separated && i > 0 ? 'an-pop__row an-pop__row--apart' : 'an-pop__row'}
            // The field keeps the focus: a press on a row would take it first.
            onMouseDown={(e) => e.preventDefault()} onMouseMove={() => setActive(i)} onClick={() => onPick(o.id)}>
            {o.content}
            {o.current ? <Check className="an-pop__check" size={14} aria-label="Chosen" /> : null}
          </li>
        ))}
      </ul>
    </>
  );
}
