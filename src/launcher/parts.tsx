import { useLayoutEffect, useRef, useState, type ClipboardEventHandler, type CSSProperties, type KeyboardEventHandler, type ReactElement, type ReactNode, type RefObject } from 'react';
import { CalendarPlus, ClipboardPaste, CornerDownLeft, Mic, ScanLine, Square, Video } from 'lucide-react';
import { Calendar, Inbox, Link, Search } from '../lib/icons/ui';
import { DsIcon } from '../lib/icons/DsIcon';
import { resolveTypeIcon } from '../lib/icons/typeIcon';
import { asTypeColor } from '../lib/typeColor';
import { objectLabel } from '../lib/objectLabel';
import { formatDuration } from '../lib/media/media';
import { matchPieces } from '../lib/search/matchText';
import { eventWhen } from '../lib/launcher/events';
import type { Dest } from '../lib/launcher/bridge';
import { formatCombo, isMac } from '../lib/keymap/keymap';
import { TOOLS, actionVerb, itemKey, type Command, type Item, type Section } from './items';
import { Kbd as UiKbd } from '../components/ui/Kbd';

const DEST_LABEL: Record<Dest, string> = { inbox: 'Inbox', today: 'Today' };
const LIST_ID = 'lx-list';
const TOOLS_ID = 'lx-tools';
/** A tool can be under the list and among its rows at once: two elements, two ids. */
const optionId = (item: Item): string => `lx-${TOOLS.includes(item) ? 'tool' : 'row'}-${itemKey(item).replace(/\s+/g, '_')}`;

const COMMAND_ICONS: Record<Command, ReactElement> = { screenshot: <ScanLine size={16} />, clipboard: <ClipboardPaste size={16} />, record: <Mic size={16} /> };
const PAGE_ICONS = { home: 'Home', calendar: 'Calendar', day: 'Calendar', inbox: 'Inbox', tasks: 'CheckSq', trash: 'Trash', settings: 'Settings' } as const;

function Kbd({ children }: { children: string }): ReactElement {
  return <UiKbd size="sm">{children}</UiKbd>;
}

interface FieldProps {
  inputRef: RefObject<HTMLInputElement | null>;
  q: string;
  /** The selected row, for screen readers: the focus never leaves the field. */
  active: Item | undefined;
  onQuery(q: string): void;
  onKeyDown: KeyboardEventHandler<HTMLInputElement>;
  onPaste: ClipboardEventHandler<HTMLInputElement>;
}

export function SearchField({ inputRef, q, active, onQuery, onKeyDown, onPaste }: FieldProps): ReactElement {
  return (
    <div className="lx-field">
      <Search className="lx-field__glyph" size={20} aria-hidden="true" />
      <input ref={inputRef} className="lx-field__input" autoFocus spellCheck={false} aria-label="Search or capture" placeholder="Search or capture…"
        role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls={`${LIST_ID} ${TOOLS_ID}`} aria-activedescendant={active && optionId(active)}
        value={q} onChange={(e) => onQuery(e.target.value)} onKeyDown={onKeyDown} onPaste={onPaste} />
    </div>
  );
}

/** Replaces the field while the mic is live. */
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

interface FootProps {
  active: Item | undefined;
  /** The mic button becomes stop and save; the others wait until it's done. */
  recording: boolean;
  dest: Dest;
  onRun(item: Item): void;
  onToggleDest(): void;
}

/** The bar under the list: what to capture beside text, and where captures land. */
export function Foot({ active, recording, dest, onRun, onToggleDest }: FootProps): ReactElement {
  const DestIcon = dest === 'inbox' ? Inbox : CalendarPlus;
  return (
    <div className="lx-foot">
      <div className="lx-tools" id={TOOLS_ID} role="listbox" aria-label="Quick actions">
        {TOOLS.map((item) => {
          if (item.kind !== 'command') return null;
          const live = recording && item.command === 'record';
          return (
            <button key={item.command} id={optionId(item)} type="button" role="option" aria-label={live ? 'Stop and save the audio note' : item.label}
              aria-selected={live || (!recording && item === active)} disabled={recording && !live}
              className="lx-tool" data-live={live || undefined} tabIndex={-1} onClick={() => onRun(item)}>
              {live ? <Square size={14} fill="currentColor" /> : COMMAND_ICONS[item.command]}
              {live ? 'Stop & save' : item.short}
            </button>
          );
        })}
      </div>
      <button type="button" className="lx-dest" onClick={onToggleDest} tabIndex={-1} aria-label={`Captures go to ${DEST_LABEL[dest]}. Switch`}>
        {/* keyed: remounts on change so the new icon and label swap in */}
        <span key={dest} className="lx-dest__swap"><DestIcon size={14} aria-hidden="true" />{DEST_LABEL[dest]}</span>
        <Kbd>tab</Kbd>
      </button>
    </div>
  );
}

interface ListProps {
  sections: Section[];
  active: Item | undefined;
  q: string;
  now: Date;
  dest: Dest;
  onHover(item: Item): void;
  onRun(item: Item): void;
}

/** The rows, under their headings. One highlight glides to the selected row instead of rows lighting up. */
export function ResultList({ sections, active, q, now, dest, onHover, onRun }: ListProps): ReactElement {
  const inner = useRef<HTMLDivElement>(null);
  const [mark, setMark] = useState<{ top: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const row = inner.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    setMark((m) => (!row ? null : m?.top === row.offsetTop && m.height === row.offsetHeight ? m : { top: row.offsetTop, height: row.offsetHeight }));
    row?.scrollIntoView?.({ block: 'nearest' });
  }, [active, sections]);
  return (
    <div className="lx-results" id={LIST_ID} role="listbox" aria-label="Results">
      <div className="lx-results__inner" ref={inner}>
        {mark && <span className="lx-mark" aria-hidden="true" style={{ transform: `translateY(${mark.top}px)`, height: mark.height }} />}
        {sections.map((section) => (
          <div key={section.label} role="group" aria-label={section.label}>
            <div className="lx-sec" aria-hidden="true">{section.label}</div>
            {section.items.map((item) => (
              // A move, not an enter: the list opens under a pointer that rests, and must not take the selection from the first row.
              <button key={itemKey(item)} id={optionId(item)} type="button" role="option" aria-selected={item === active}
                className="lx-row" tabIndex={-1} onMouseMove={() => { if (item !== active) onHover(item); }} onClick={() => onRun(item)}>
                <RowBody item={item} q={q} now={now} dest={dest} />
                {/* Shown on the selected row only, and read out with it: Enter on an event can start a recording. */}
                <span className="lx-row__hint">{actionVerb(item, now)} <CornerDownLeft size={12} /></span>
              </button>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function Tile({ color, children }: { color?: string | null; children: ReactNode }): ReactElement {
  const c = asTypeColor(color);
  return <span className="lx-row__ic" style={c ? { '--_s': `var(--type-${c}-solid)`, '--_b': `var(--type-${c}-soft)` } as CSSProperties : undefined}>{children}</span>;
}

/** A row's words: its title, and a quieter line under it when there is one. */
function Words({ title, sub }: { title: ReactNode; sub?: ReactNode }): ReactElement {
  return <span className="lx-row__t">{title}{sub ? <span className="lx-row__sub">{sub}</span> : null}</span>;
}

function RowBody({ item, q, now, dest }: { item: Item; q: string; now: Date; dest: Dest }): ReactElement {
  switch (item.kind) {
    case 'event': {
      const { occ, color, people } = item.event.row;
      const when = eventWhen(item.event, now);
      return (
        <>
          <Tile color={color}>{occ.videoUrl ? <Video /> : <Calendar />}</Tile>
          <Words title={occ.title} sub={people} />
          <span className="lx-row__when">{when.note} <b>{when.at}</b></span>
        </>
      );
    }
    case 'place':
      return (
        <>
          <Tile><DsIcon name={PAGE_ICONS[item.place.target.kind as keyof typeof PAGE_ICONS]} /></Tile>
          <Words title={item.place.label} />
          {item.place.meta ? <span className="lx-row__when">{item.place.meta}</span> : null}
        </>
      );
    case 'object': {
      const { title, icon, color, meta, snippet } = item.hit;
      return (
        <>
          <Tile color={color}>{resolveTypeIcon(icon)}</Tile>
          <Words title={objectLabel(title)} sub={snippet && matchPieces(snippet, q).map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : p.text))} />
          {meta ? <span className="lx-row__meta">{meta}</span> : null}
        </>
      );
    }
    case 'command':
      return <><Tile>{COMMAND_ICONS[item.command]}</Tile><Words title={item.label} /><Lands dest={dest} /></>;
    case 'capture':
      return <><Tile>{dest === 'inbox' ? <Inbox /> : <CalendarPlus />}</Tile><Words title={<>Capture <q>{item.text}</q></>} /><Lands dest={dest} direct /></>;
    case 'link':
      return <><Tile><Link /></Tile><Words title={<>Save link <span className="lx-row__url">{item.url}</span></>} /><Lands dest={dest} direct /></>;
  }
}

/** Where a capture goes; `direct`: the keys that capture from any row. */
function Lands({ dest, direct = false }: { dest: Dest; direct?: boolean }): ReactElement {
  return <span className="lx-row__meta">to {DEST_LABEL[dest]}{direct ? <Kbd>{formatCombo('Mod+Enter', isMac())}</Kbd> : null}</span>;
}
