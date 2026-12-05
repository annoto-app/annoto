import { useLayoutEffect, useRef, useState, type ClipboardEventHandler, type KeyboardEventHandler, type ReactElement, type RefObject } from 'react';
import { CalendarPlus, ClipboardPaste, CornerDownLeft, Mic, ScanLine, Square } from 'lucide-react';
import { Inbox, Link, Search } from '../lib/icons/ui';
import { resolveTypeIcon } from '../lib/icons/typeIcon';
import { asTypeColor } from '../lib/typeColor';
import { objectLabel } from '../lib/objectLabel';
import { formatDuration } from '../lib/media/media';
import type { Dest } from '../lib/launcher/bridge';
import { actionVerb, type Command, type Item } from './items';
import { Kbd as UiKbd } from '../components/ui/Kbd';

const DEST_LABEL: Record<Dest, string> = { inbox: 'Inbox', today: 'Today' };

const COMMAND_ICONS: Record<Command, (size: number) => ReactElement> = {
  screenshot: (s) => <ScanLine size={s} />,
  clipboard: (s) => <ClipboardPaste size={s} />,
  record: (s) => <Mic size={s} />,
};

export function Kbd({ children }: { children: string }): ReactElement {
  return <UiKbd size="sm">{children}</UiKbd>;
}

interface FieldProps {
  inputRef: RefObject<HTMLInputElement | null>;
  q: string;
  dest: Dest;
  onQuery(q: string): void;
  onKeyDown: KeyboardEventHandler<HTMLInputElement>;
  onPaste: ClipboardEventHandler<HTMLInputElement>;
  onToggleDest(): void;
}

/** The capsule: glyph, field, and where captures land (icon swaps on change). */
export function SearchField({ inputRef, q, dest, onQuery, onKeyDown, onPaste, onToggleDest }: FieldProps): ReactElement {
  const DestIcon = dest === 'inbox' ? Inbox : CalendarPlus;
  return (
    <div className="lx-field">
      <Search className="lx-field__glyph" size={20} aria-hidden="true" />
      <input ref={inputRef} className="lx-field__input" autoFocus spellCheck={false} aria-label="Capture or search"
        placeholder="Capture or search…"
        value={q} onChange={(e) => onQuery(e.target.value)} onKeyDown={onKeyDown} onPaste={onPaste} />
      <button type="button" className="lx-dest" onClick={onToggleDest} tabIndex={-1}
        aria-label={`Captures go to ${DEST_LABEL[dest]}. Switch`}>
        {/* keyed: remounts on change so the new icon/label swaps in */}
        <span key={dest} className="lx-dest__swap"><DestIcon size={14} aria-hidden="true" />{DEST_LABEL[dest]}</span>
        <Kbd>tab</Kbd>
      </button>
    </div>
  );
}

/** Replaces the capsule's contents while the mic is live. */
export function RecordingField({ elapsed, levels, dest }: { elapsed: number; levels: number[]; dest: Dest }): ReactElement {
  return (
    <div className="lx-field lx-field--rec" role="status" aria-label={`Recording, ${formatDuration(elapsed)}`}>
      <span className="lx-rec__dot" aria-hidden="true" />
      <span className="lx-rec__time">{formatDuration(elapsed)}</span>
      <span className="lx-rec__meter" aria-hidden="true">
        {levels.map((v, i) => <i key={i} style={{ transform: `scaleY(${Math.max(0.08, v)})` }} />)}
      </span>
      <span className="lx-rec__keys"><Kbd>↵</Kbd> save to {DEST_LABEL[dest]} <Kbd>esc</Kbd> discard</span>
    </div>
  );
}

interface ToolsProps {
  items: Item[];
  selected: number;
  /** Typing gives the field the whole row: the tools step aside. */
  hidden: boolean;
  /** The mic button becomes stop & save; the others wait until it's done. */
  recording: boolean;
  onRun(item: Item): void;
}

/** Round buttons beside the field. Only keyboard selection opens a tool into a labelled
 *  pill; the mouse gets a quiet tint and a tooltip, so hovering never reflows the row. */
export function Tools({ items, selected, hidden, recording, onRun }: ToolsProps): ReactElement {
  return (
    <div className="lx-tools" role="listbox" aria-label="Quick actions" aria-hidden={hidden || undefined} data-hidden={hidden || undefined}>
      {items.map((item, i) => {
        if (item.kind !== 'command') return null;
        const live = recording && item.command === 'record';
        const label = live ? 'Stop and save the audio note' : item.label;
        // ponytail: the one native title left on purpose. The launcher's window is only as tall as its bar, so the
        // app's tooltip would be cut off; the system's draws outside the window.
        return (
          <button key={item.command} type="button" role="option" title={label} aria-label={label}
            aria-selected={live || (!hidden && !recording && i === selected)} disabled={recording && !live}
            className="lx-tool" data-live={live || undefined} tabIndex={-1} onClick={() => onRun(item)}>
            {live ? <Square size={16} fill="currentColor" /> : COMMAND_ICONS[item.command](18)}
            <span className="lx-tool__label" aria-hidden="true">{live ? 'Stop & save' : item.short}</span>
          </button>
        );
      })}
    </div>
  );
}

interface ListProps {
  items: Item[];
  selected: number;
  dest: Dest;
  onHover(i: number): void;
  onRun(item: Item): void;
}

/** Results card. One highlight glides to the selected row instead of rows lighting up. */
export function ResultList({ items, selected, dest, onHover, onRun }: ListProps): ReactElement {
  const rows = useRef<(HTMLButtonElement | null)[]>([]);
  const [mark, setMark] = useState<{ top: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const row = rows.current[selected];
    setMark(row ? { top: row.offsetTop, height: row.offsetHeight } : null);
    row?.scrollIntoView?.({ block: 'nearest' });
  }, [selected, items.length]);
  // A note pinned above the actions (its exact title was typed) gets its own heading.
  const section = (i: number) =>
    items[i].kind !== 'open' ? 'Actions' : i === 0 && items[1] && items[1].kind !== 'open' ? 'Top hit' : 'Objects';
  return (
    <div className="lx-results" role="listbox" aria-label="Results">
      <div className="lx-results__inner">
        {mark && <span className="lx-mark" aria-hidden="true" style={{ transform: `translateY(${mark.top}px)`, height: mark.height }} />}
        {items.map((item, i) => (
          <div key={i} role="presentation">
            {(i === 0 || section(i) !== section(i - 1)) && <div className="lx-sec">{section(i)}</div>}
            <button ref={(el) => { rows.current[i] = el; }} type="button" role="option" aria-selected={i === selected}
              className="lx-row" tabIndex={-1} onMouseEnter={() => onHover(i)} onClick={() => onRun(item)}>
              <RowBody item={item} dest={dest} />
              <span className="lx-row__hint" aria-hidden="true">{actionVerb(item)} <CornerDownLeft size={12} /></span>
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

function RowBody({ item, dest }: { item: Item; dest: Dest }): ReactElement {
  if (item.kind === 'open') {
    const c = asTypeColor(item.hit.type?.color);
    return (
      <>
        <span className="lx-row__ic" style={c ? { color: `var(--type-${c}-solid)`, background: `var(--type-${c}-soft)` } : undefined}>
          {resolveTypeIcon(item.hit.type?.icon)}
        </span>
        <span className="lx-row__t">{objectLabel(item.hit.title)}</span>
        {item.hit.type && <span className="lx-row__meta">{item.hit.type.name}</span>}
      </>
    );
  }
  const DestIcon = dest === 'inbox' ? Inbox : CalendarPlus;
  const [icon, label] =
    item.kind === 'capture' ? [<DestIcon size={16} />, <>Capture <q>{item.text}</q></>]
      : item.kind === 'link' ? [<Link size={16} />, <>Save link <span className="lx-row__url">{item.url}</span></>]
        : [COMMAND_ICONS[item.command](16), item.label];
  return (
    <>
      <span className="lx-row__ic">{icon}</span>
      <span className="lx-row__t">{label}</span>
      <span className="lx-row__meta">to {DEST_LABEL[dest]}</span>
    </>
  );
}
