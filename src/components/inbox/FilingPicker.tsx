import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode } from 'react';
import { isPhone } from '../../hooks/usePhone';
import { Search } from '../../lib/icons/ui';
import { resolveTypeIcon } from '../../lib/icons/typeIcon';
import { comboOf, formatCombo, isMac, keysFor } from '../../lib/keymap/keymap';
import { objectLabel } from '../../lib/objectLabel';
import { asTypeColor } from '../../lib/typeColor';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import type { AnnotoObject } from '../../types/domain';
import { shortcutLabel } from '../settings/keys';
import { EmptyState } from '../ui/EmptyState';
import { Input } from '../ui/Input';
import { Kbd } from '../ui/Kbd';
import { Popover } from '../ui/Popover';

export type PickerMode = 'type' | 'link';

export interface PickerOption {
  id: string;
  label: string;
  color?: string;
  icon?: ReactNode;
}

interface Props {
  mode: PickerMode;
  item: AnnotoObject;
  onPick: (option: PickerOption) => void;
  onClose: (refocus: boolean) => void;
  /** The Inbox's own keys go on working from here: to the other list, archive, undo. */
  onMode: (mode: PickerMode) => void;
  onArchive: () => void;
  onUndo: () => boolean;
}

/** Rows the link list shows: one per number key. */
const LINK_ROWS = 9;

/** The types a capture can become, or the objects it can be linked into (those matching `filter`). */
function useOptions(mode: PickerMode, itemId: string, filter: string): PickerOption[] {
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const objects = useWorkspaceSelector((s) => s.objects);
  const dailyNoteTypeId = useWorkspaceSelector((s) => s.dailyNoteTypeId);
  const looks = (typeId: string) => {
    const type = objectTypes.find((t) => t.id === typeId);
    return { color: asTypeColor(type?.color), icon: resolveTypeIcon(type?.icon ?? undefined) };
  };
  if (mode === 'type') {
    return objectTypes.filter((t) => t.id !== dailyNoteTypeId).map((t) => ({ id: t.id, label: t.name, ...looks(t.id) }));
  }
  const wanted = filter.trim() ? filter.toLowerCase() : '';
  return objects
    .filter((o) => o.typeId !== dailyNoteTypeId && o.id !== itemId && (o.title ?? '').toLowerCase().includes(wanted))
    .slice(0, LINK_ROWS)
    .map((o) => ({ id: o.id, label: objectLabel(o.title), ...looks(o.typeId) }));
}

/** The row a number key asks for. With a filter field digits type there, so only ⌘ (Ctrl) picks. */
function numberOf(e: KeyboardEvent, mode: PickerMode): number | null {
  const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code)?.[1];
  const withMod = isMac() ? e.metaKey : e.ctrlKey;
  return digit && !e.altKey && !e.shiftKey && (withMod || mode === 'type') ? Number(digit) - 1 : null;
}

function Option({ option, id, selected, hint, onActive, onPick }: { option: PickerOption; id: string; selected: boolean; hint: string | null; onActive: () => void; onPick: () => void }): ReactElement {
  const tint = option.color ? { color: `var(--type-${option.color}-solid)`, background: `var(--type-${option.color}-soft)` } : undefined;
  return (
    <button type="button" id={id} className="app-palette__row" role="option" aria-selected={selected} tabIndex={-1}
      // The focus stays on the list: the arrows and the numbers go on working after a click.
      // The second click of a double click would file the next capture, which is there by then.
      onMouseDown={(e) => e.preventDefault()} onMouseMove={onActive} onClick={(e) => { if (e.detail < 2) onPick(); }}>
      <span className="app-palette__ic" style={tint}>{option.icon}</span>
      <span className="app-palette__t">{option.label}</span>
      {hint ? <Kbd size="sm">{hint}</Kbd> : null}
    </button>
  );
}

/** File as… / Link to…, beside the row: a number, the arrows and ↵, or a click. */
export function FilingPicker({ mode, item, onPick, onClose, onMode, onArchive, onUndo }: Props): ReactElement {
  const [active, setActive] = useState(0);
  const [filter, setFilter] = useState('');
  const options = useOptions(mode, item.id, filter);
  const listId = useId();
  const list = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const optionId = (i: number) => `${listId}-${i}`;
  const at = Math.min(active, options.length - 1);

  useEffect(() => { ((isPhone() ? null : field.current) ?? list.current)?.focus({ preventScroll: true }); }, []);
  useEffect(() => { document.getElementById(`${listId}-${at}`)?.scrollIntoView?.({ block: 'nearest' }); }, [listId, at]);

  const move = (to: number) => setActive(Math.max(0, Math.min(options.length - 1, to)));

  /** The Inbox's letters and ⌘Z; true when the key was one of them. */
  function inboxKey(e: KeyboardEvent): boolean {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') return !filter && onUndo();
    // In the link filter letters type; an empty one gives way back to the types.
    if (mode === 'link') {
      if (e.key !== 'Backspace' || filter || e.repeat) return false;
      onMode('type');
      return true;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return false;
    const combo = comboOf(e.nativeEvent);
    if (combo === keysFor('inboxLink')) onMode('link');
    else if (combo === keysFor('inboxArchive') && !e.repeat) onArchive();
    else return false;
    return true;
  }

  function onKeyDown(e: KeyboardEvent): void {
    const number = numberOf(e, mode);
    if (e.key === 'ArrowDown') move(at + 1);
    else if (e.key === 'ArrowUp') move(at - 1);
    // A held key files one, not the whole Inbox.
    else if (e.key === 'Enter') { if (!e.repeat && options[at]) onPick(options[at]); }
    else if (number !== null) { if (!e.repeat && options[number]) onPick(options[number]); }
    else if (e.key === 'Tab') onClose(true);
    else if (!inboxKey(e)) return;
    e.preventDefault();
    // Also keeps ⌘1–9 from switching the tabs behind.
    e.stopPropagation();
  }

  const hintFor = (i: number) => (i >= LINK_ROWS ? null : mode === 'type' ? String(i + 1) : formatCombo(`Mod+Digit${i + 1}`, isMac()));
  const title = mode === 'type' ? 'File as…' : 'Link to…';

  return (
    <Popover label={`${mode === 'type' ? 'File' : 'Link'} “${objectLabel(item.title)}”`} align="end" onClose={onClose}>
      <div className="ibx-pick" onKeyDown={onKeyDown}>
        <p className="ibx-pick__title">{title}</p>
        {mode === 'link' ? (
          <Input ref={field} size="sm" leadingIcon={<Search />} placeholder="Filter objects…" aria-label="Filter objects"
            aria-controls={listId} aria-activedescendant={options[at] ? optionId(at) : undefined}
            value={filter} onChange={(e) => { setFilter(e.target.value); setActive(0); }} />
        ) : null}
        <div ref={list} id={listId} className="ibx-pick__list" role="listbox" aria-label={title}
          tabIndex={mode === 'type' ? 0 : -1} aria-activedescendant={mode === 'type' && options[at] ? optionId(at) : undefined}>
          {options.map((o, i) => (
            <Option key={o.id} id={optionId(i)} option={o} selected={i === at} hint={hintFor(i)} onActive={() => setActive(i)} onPick={() => onPick(o)} />
          ))}
        </div>
        {options.length === 0 ? <EmptyState className="app-palette__empty" role="status" icon={<Search />} title="No objects match" /> : null}
        <p className="ibx-pick__keys">
          {mode === 'type' ? (
            <>
              <span><Kbd size="sm">{shortcutLabel('inboxLink')}</Kbd> link</span>
              <span><Kbd size="sm">{shortcutLabel('inboxArchive')}</Kbd> archive</span>
            </>
          ) : <span><Kbd size="sm">⌫</Kbd> types</span>}
          <span><Kbd size="sm">esc</Kbd> close</span>
        </p>
      </div>
    </Popover>
  );
}
