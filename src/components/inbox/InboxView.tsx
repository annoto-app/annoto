import { useCallback, useEffect, useRef, useState } from 'react';
import { AudioLines } from 'lucide-react';
import { Plus, Check, FileText, Image, Link, Search } from '../../lib/icons/ui';
import { ViewShell } from '../shell/ViewShell';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { useWorkspaceSelector } from '../../stores/WorkspaceContext';
import { relativeTime } from '../../lib/date/relativeTime';
import { asTypeColor } from '../../lib/typeColor';
import { resolveTypeIcon } from '../../lib/icons/typeIcon';
import type { AnnotoObject, ObjectType } from '../../types/domain';
import { Dialog, useDialog } from '../ui/Dialog';
import { objectLabel } from '../../lib/objectLabel';
import { comboOf, formatCombo, isMac, keysFor } from '../../lib/keymap/keymap';
import { isTyping } from '../../lib/keymap/isTyping';
import { shortcutLabel } from '../settings/keys';
import { runToastAction, showToast, undoKeyHint } from '../toast/toastStore';
import { Kbd } from '../ui/Kbd';
import { EmptyState } from '../ui/EmptyState';
import { linkParts } from '../../lib/webLink';
import { openExternal } from '../../lib/openExternal';
import { useInboxDrop } from './useInboxDrop';

// ── Picker palette (type / link) ─────────────────────────────────────────────
interface PickerOption {
  id: string;
  label: string;
  color?: string;
  icon?: React.ReactNode;
}

interface IbxPickerProps {
  title: string;
  options: PickerOption[];
  onPick: (o: PickerOption) => void;
  onClose: () => void;
  /** A filter field in the header (link picker). */
  filterInput?: React.ReactNode;
}

/** ⌘ on a Mac, Ctrl elsewhere: the modifier that picks a row by number while the filter has the cursor. */
const withMod = (e: KeyboardEvent): boolean => (isMac() ? e.metaKey : e.ctrlKey);

function IbxPicker({ title, options, onPick, onClose, filterInput }: IbxPickerProps): React.ReactElement {
  // With a filter field, digits type there, so a row's number is picked with ⌘ (Ctrl): its hint says so.
  const numberHint = (n: number) => (filterInput ? formatCombo(`Mod+Digit${n}`, isMac()) : String(n));
  const [active, setActive] = useState(0);
  const dialog = useDialog(onClose);
  const { closing, close } = dialog;
  const pick = useCallback((o: PickerOption) => { onPick(o); close(); }, [onPick, close]);

  useEffect(() => {
    if (closing) return;
    const h = (e: KeyboardEvent) => {
      const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code)?.[1];
      // Enter on Close (reached with Tab) presses Close, not the chosen row.
      if (e.key === 'Enter' && (e.target as Element | null)?.closest?.('.an-dialog__head button')) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActive((a) => Math.min(options.length - 1, a + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActive((a) => Math.max(0, a - 1));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (options[active]) pick(options[active]);
      } else if (e.key === 'Escape') {
        e.stopPropagation();
        close();
      } else if (digit && !e.altKey && !e.shiftKey && (withMod(e) || !isTyping(e.target))) {
        // A plain digit picks only outside a text field: in the link filter it types. ⌘1–9 picks anywhere,
        // and stops here so the tabs behind the dialog don't switch.
        e.preventDefault();
        e.stopPropagation();
        const i = Number(digit) - 1;
        if (options[i]) pick(options[i]);
      }
    };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, [active, options, pick, close, closing]);

  return (
    <Dialog
      control={dialog}
      size="sm"
      title={title}
      headerEnd={filterInput}
      bodyClassName="ibx-picker"
      footer={
        <span className="an-dialog__note ibx-picker__keys">
          <span className="h"><Kbd size="sm">↑</Kbd><Kbd size="sm">↓</Kbd> choose</span>
          <span className="h"><Kbd size="sm">↵</Kbd> confirm</span>
          <span className="h"><Kbd size="sm">esc</Kbd> close</span>
        </span>
      }
    >
      <div role="listbox" aria-label={title}>
        {options.map((o, i) => (
          <button
            key={o.id}
            className="app-palette__row"
            role="option"
            aria-selected={active === i}
            tabIndex={-1}
            onMouseMove={() => setActive(i)}
            onClick={() => pick(o)}
            type="button"
          >
            <span
              className="app-palette__ic"
              style={
                o.color
                  ? { color: `var(--type-${o.color}-solid)`, background: `var(--type-${o.color}-soft)` }
                  : undefined
              }
            >
              {o.icon}
            </span>
            <span className="app-palette__t">{o.label}</span>
            {i < 9 && <Kbd size="sm">{numberHint(i + 1)}</Kbd>}
          </button>
        ))}
        {options.length === 0 && (
          <EmptyState className="app-palette__empty" role="status" icon={<Search />} title="No objects match" />
        )}
      </div>
    </Dialog>
  );
}

/** What a capture is, from its title: an address, a file's name, or words. */
function captureKind(title: string): { Icon: typeof FileText | typeof AudioLines; label: string } {
  if (linkParts(title)) return { Icon: Link, label: 'Link' };
  if (/\.(png|jpe?g|gif|webp|avif|heic|svg|tiff?)$/i.test(title)) return { Icon: Image, label: 'Image' };
  if (/\.(mp3|m4a|wav|ogg|aac|flac|webm)$/i.test(title)) return { Icon: AudioLines, label: 'Audio' };
  return { Icon: FileText, label: 'Quick capture' };
}

/** The capture's words. A link shows its site, and opens in the browser. */
function CaptureText({ title }: { title: string }): React.ReactElement {
  const link = linkParts(title);
  if (!link) return <span className="ibx-item__t">{objectLabel(title)}</span>;
  return (
    <a className="ibx-item__t ibx-item__link" href={title} draggable={false} onClick={(e) => { e.preventDefault(); openExternal(title); }}>
      {link.site}<span>{link.rest}</span>
    </a>
  );
}

// ── Picker state ──────────────────────────────────────────────────────────────
type PickerMode = 'type' | 'link';
interface PickerState { mode: PickerMode; item: AnnotoObject }

// ── InboxView ─────────────────────────────────────────────────────────────────
export function InboxView(): React.ReactElement {
  // Store slices
  const inboxObjects = useWorkspaceSelector((s) => s.inboxObjects);
  const objectTypes = useWorkspaceSelector((s) => s.objectTypes);
  const objects = useWorkspaceSelector((s) => s.objects);
  const dailyNoteTypeId = useWorkspaceSelector((s) => s.dailyNoteTypeId);
  const captureToInbox = useWorkspaceSelector((s) => s.captureToInbox);
  const inboxArchive = useWorkspaceSelector((s) => s.inboxArchive);
  const inboxRestore = useWorkspaceSelector((s) => s.inboxRestore);
  const inboxAssignType = useWorkspaceSelector((s) => s.inboxAssignType);
  const inboxLinkTo = useWorkspaceSelector((s) => s.inboxLinkTo);

  // Local UI state
  const [focus, setFocus] = useState(0);
  const [picker, setPicker] = useState<PickerState | null>(null);
  const [leaving, setLeaving] = useState<string | null>(null);
  // The last capture was filed while watching: inbox zero gets its moment.
  const [cleared, setCleared] = useState(false);
  const [captureValue, setCaptureValue] = useState('');
  const [linkFilter, setLinkFilter] = useState('');

  const { over, drop } = useInboxDrop();
  const capRef = useRef<HTMLInputElement>(null);
  // The Undo toast of the last triage step: ⌘Z runs it while it is on screen.
  const undoToast = useRef<string | null>(null);
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Cancel a pending leave animation if the view unmounts mid-flight
  // (e.g. navigating away during the 170ms leave window).
  useEffect(
    () => () => {
      if (leaveTimer.current) clearTimeout(leaveTimer.current);
    },
    [],
  );

  // Focus clamp helper
  const clamp = useCallback(
    (i: number, len: number = inboxObjects.length) => Math.max(0, Math.min(len - 1, i)),
    [inboxObjects.length],
  );

  const handleUndo = useCallback(() => {
    if (undoToast.current) runToastAction(undoToast.current);
  }, []);

  // ── Leave animation → then call store action ─────────────────────────────
  // Undo puts `item` back as it was; `linkedTo` is the note a link filing wrote into.
  const removeItem = useCallback(
    (item: AnnotoObject, msg: string, storeAction: () => Promise<void>, linkedTo?: string) => {
      setLeaving(item.id);
      const isLast = inboxObjects.length === 1;
      if (leaveTimer.current) clearTimeout(leaveTimer.current);
      leaveTimer.current = setTimeout(() => {
        if (isLast) setCleared(true);
        void storeAction().then(() => {
          undoToast.current = showToast({
            key: 'inbox',
            tone: 'done',
            text: msg,
            action: { label: 'Undo', hint: undoKeyHint(), run: () => void inboxRestore(item, linkedTo) },
          });
        });
        setLeaving(null);
        setFocus((f) => clamp(f, Math.max(0, inboxObjects.length - 1)));
      }, 170);
    },
    [inboxObjects.length, clamp, inboxRestore],
  );

  // ── Keyboard triage ─────────────────────────────────────────────────────────
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      // Picker handles its own keys; main handler inert while open
      if (picker) return;

      const tag = ((e.target as HTMLElement)?.tagName ?? '').toLowerCase();
      const isEditable =
        tag === 'input' || tag === 'textarea' || !!(e.target as HTMLElement)?.closest?.('[contenteditable]');

      // ⌘Z / Ctrl+Z — undo (fires even from input)
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndo();
        return;
      }

      // ⌘T, ⌘K, ⌘N… belong to the app; the inbox keys are bare letters only.
      if (isEditable || e.metaKey || e.ctrlKey || e.altKey) return;

      const it = inboxObjects[focus];
      // The letters are the person's (Settings › Keyboard); the arrows always move too.
      const combo = comboOf(e);
      if (e.key === 'ArrowDown' || combo === keysFor('inboxNext')) {
        e.preventDefault();
        setFocus((f) => clamp(f + 1));
      } else if (e.key === 'ArrowUp' || combo === keysFor('inboxPrev')) {
        e.preventDefault();
        setFocus((f) => clamp(f - 1));
      } else if (combo === keysFor('inboxType')) {
        if (it) { e.preventDefault(); setPicker({ mode: 'type', item: it }); }
      } else if (combo === keysFor('inboxLink')) {
        if (it) { e.preventDefault(); setLinkFilter(''); setPicker({ mode: 'link', item: it }); }
      } else if (combo === keysFor('inboxArchive')) {
        if (it) {
          e.preventDefault();
          removeItem(it, 'Archived', () => inboxArchive(it.id));
        }
      } else if (combo === keysFor('inboxCapture')) {
        e.preventDefault();
        capRef.current?.focus();
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [inboxObjects, focus, picker, clamp, handleUndo, removeItem, inboxArchive]);

  // ── Picker options ──────────────────────────────────────────────────────────
  const nonDailyTypes: ObjectType[] = objectTypes.filter((t) => t.id !== dailyNoteTypeId);

  const typeOptions: PickerOption[] = nonDailyTypes.map((t) => {
    const c = asTypeColor(t.color);
    return {
      id: t.id,
      label: t.name,
      color: c,
      icon: resolveTypeIcon(t.icon ?? undefined),
    };
  });

  const captureId = picker?.mode === 'link' ? picker.item.id : null;
  const filteredObjects = objects
    .filter((o) => {
      if (o.typeId === dailyNoteTypeId) return false;
      if (o.id === captureId) return false; // exclude the capture itself
      if (!linkFilter.trim()) return true;
      return (o.title ?? '').toLowerCase().includes(linkFilter.toLowerCase());
    })
    .slice(0, 9);

  const linkOptions: PickerOption[] = filteredObjects.map((o) => {
    const t = objectTypes.find((tp) => tp.id === o.typeId);
    const c = asTypeColor(t?.color);
    return {
      id: o.id,
      label: objectLabel(o.title),
      color: c,
      icon: resolveTypeIcon(t?.icon ?? undefined),
    };
  });

  // ── Picker pick handler ─────────────────────────────────────────────────────
  const onPick = useCallback(
    (o: PickerOption) => {
      if (!picker) return;
      // The picker closes itself (with its fade when clicked), then unmounts through onClose.
      const { mode, item } = picker;
      if (mode === 'type') {
        removeItem(item, `Filed as ${o.label}`, () => inboxAssignType(item.id, o.id));
      } else {
        removeItem(item, `Linked to ${o.label}`, () => inboxLinkTo(item.id, o.id), o.id);
      }
    },
    [picker, removeItem, inboxAssignType, inboxLinkTo],
  );

  // ── Quick capture ───────────────────────────────────────────────────────────
  const handleCaptureKey = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter' && captureValue.trim()) {
        void captureToInbox(captureValue.trim()).then(() => {
          setCaptureValue('');
          setFocus(0);
        });
      }
      if (e.key === 'Escape') e.currentTarget.blur();
    },
    [captureValue, captureToInbox],
  );

  // ── Render ───────────────────────────────────────────────────────────────────
  const crumb = (
    <>
      <span className="app-crumb-cur">Inbox</span>
      {inboxObjects.length > 0 && (
        <span className="app-count">{inboxObjects.length}</span>
      )}
    </>
  );

  const captureButton = (
    <Button
      variant="primary"
      size="sm"
      leadingIcon={<Plus size={14} aria-hidden="true" />}
      onClick={() => capRef.current?.focus()}
    >
      Capture
    </Button>
  );

  return (
    <ViewShell label="Inbox" crumb={crumb} actions={captureButton}>
      <div className={over ? 'ibx drag-over' : 'ibx'} {...drop}>

        {/* Quick capture input */}
        <div className="ibx-cap">
          <Input
            ref={capRef}
            size="lg"
            placeholder="Capture a thought…"
            value={captureValue}
            onChange={(e) => setCaptureValue(e.target.value)}
            onKeyDown={handleCaptureKey}
            aria-label="Quick capture"
            leadingIcon={<Plus />}
            trailingIcon={captureValue.trim() ? <Kbd>↵</Kbd> : <span className="ibx-cap__key" aria-hidden="true"><Kbd>{shortcutLabel('inboxCapture')}</Kbd></span>}
          />
        </div>

        {/* Item list or inbox-zero */}
        {inboxObjects.length === 0 ? (
          <EmptyState size="page" tone="success" className={cleared ? 'ibx-zero--cleared' : undefined} icon={<Check />}
            title="Inbox zero" hint={`Everything is filed. New captures from ${shortcutLabel('search')} and shares land here.`} />
        ) : (
          <div className="ibx-list">
            {inboxObjects.map((it, i) => {
              const isFocused = i === focus;
              const isLeaving = leaving === it.id;
              const { Icon, label } = captureKind(it.title);
              return (
                <div
                  key={it.id}
                  className={[
                    'ibx-item',
                    isFocused ? 'ibx-item--focus' : '',
                    isLeaving ? 'ibx-item--leave' : '',
                  ].filter(Boolean).join(' ')}
                  tabIndex={0}
                  onFocus={() => setFocus(i)}
                  onMouseMove={() => focus !== i && setFocus(i)}
                >
                  <span
                    className="ibx-item__ic"
                    style={{
                      color: 'var(--type-slate-solid)',
                      background: 'var(--type-slate-soft)',
                    }}
                  >
                    <Icon size={15} aria-hidden="true" />
                  </span>

                  {/* Body */}
                  <span className="ibx-item__body">
                    <CaptureText title={it.title} />
                    <span className="ibx-item__meta">
                      {relativeTime(it.createdAt)} · {label}
                    </span>
                  </span>

                  {/* Triage actions */}
                  <span className="ibx-item__acts">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setPicker({ mode: 'type', item: it })}
                    >
                      Type <Kbd size="sm">{shortcutLabel('inboxType')}</Kbd>
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => { setLinkFilter(''); setPicker({ mode: 'link', item: it }); }}
                    >
                      Link <Kbd size="sm">{shortcutLabel('inboxLink')}</Kbd>
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => removeItem(it, 'Archived', () => inboxArchive(it.id))}
                    >
                      Archive <Kbd size="sm">{shortcutLabel('inboxArchive')}</Kbd>
                    </Button>
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {/* Keyboard hints */}
        {inboxObjects.length > 0 && (
          <div className="ibx-hints">
            <span className="h"><Kbd size="sm">↑</Kbd><Kbd size="sm">↓</Kbd> navigate</span>
            <span className="h"><Kbd size="sm">{shortcutLabel('inboxType')}</Kbd> assign type</span>
            <span className="h"><Kbd size="sm">{shortcutLabel('inboxLink')}</Kbd> link to object</span>
            <span className="h"><Kbd size="sm">{shortcutLabel('inboxArchive')}</Kbd> archive</span>
            <span className="h"><Kbd size="sm">{undoKeyHint()}</Kbd> undo</span>
          </div>
        )}
      </div>

      {/* Type / Link picker */}
      {picker && (
        <IbxPicker
          title={picker.mode === 'type' ? 'File as…' : 'Link to…'}
          options={picker.mode === 'type' ? typeOptions : linkOptions}
          onPick={onPick}
          onClose={() => setPicker(null)}
          filterInput={
            picker.mode === 'link' ? (
              <Input
                leadingIcon={<Search />}
                placeholder="Filter objects…"
                value={linkFilter}
                onChange={(e) => setLinkFilter(e.target.value)}
                aria-label="Filter objects"
              />
            ) : undefined
          }
        />
      )}
    </ViewShell>
  );
}
