import { useId, useLayoutEffect, useMemo, useState, type KeyboardEvent, type ReactElement } from 'react';
import type { DateItem } from './DateSuggestion';
import { DocDateMenu } from './DocDateMenu';
import { Input } from '../ui/Input';

export interface DatePillPickerProps {
  /** The menu's rows for what is typed (the `!` menu's, at the pill). */
  items: (query: string) => DateItem[];
  onPick: (item: DateItem) => void;
  /** Escape: close and give the note its focus back. */
  onCancel: () => void;
  /** Focus left the field (a click elsewhere): close and leave focus where it went. */
  onClose: () => void;
  /** The rows changed, so the menu's height did: place it again (as the `!` menu does on each key). */
  onResults?: () => void;
}

/** The `!` menu with a field on top: type a date or rule as after `!`, or pick a row. */
export function DatePillPicker({ items, onPick, onCancel, onClose, onResults }: DatePillPickerProps): ReactElement {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const results = useMemo(() => items(query), [items, query]);
  const listId = useId();
  useLayoutEffect(() => onResults?.(), [results, onResults]);

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>): void => {
    const n = results.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (n) setActive((a) => (a + (e.key === 'ArrowDown' ? 1 : n - 1)) % n);
    } else if (e.key === 'Enter') {
      if (results[active]) onPick(results[active]);
    } else if (e.key === 'Escape') {
      onCancel();
    } else {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
  };

  const field = (
    <Input
      size="sm"
      autoFocus
      value={query}
      placeholder="Date or repeat…"
      aria-label="Date or repeat"
      role="combobox"
      aria-expanded="true"
      aria-autocomplete="list"
      aria-controls={listId}
      aria-activedescendant={results[active] ? `${listId}-${active}` : undefined}
      onChange={(e) => {
        setQuery(e.target.value);
        setActive(0);
      }}
      onKeyDown={onKeyDown}
      onBlur={onClose}
    />
  );
  return <DocDateMenu results={results} activeIndex={active} onPick={onPick} search={field} listId={listId} />;
}
